import { randomBytes } from "node:crypto";
import Anthropic from "@anthropic-ai/sdk";
import { config } from "../config.js";
import { pool } from "../db/pool.js";
import { badRequest, notFound } from "../lib/errors.js";
import { logger } from "../lib/logger.js";
import { bus, type BusEvent } from "../realtime/bus.js";
import { deleteIntegration, getIntegration, listIntegrations, saveIntegration, type IntegrationRow } from "../repositories/integrations.repo.js";
import { getSettings, saveSettings } from "../repositories/settings.repo.js";
import { setBusinessGeminiKey, setBusinessKey } from "../ai/runner.js";
import { createGeminiInteraction, geminiInteractionText } from "../lib/gemini-api.js";
import { startTelegram } from "../channels/telegram.js";
import { requireTenant } from "../tenancy/context.js";
import { forEachTenant } from "../tenancy/tenants.js";
import { PROVIDERS, type Provider } from "./catalog.js";
import { startWhatsApp, whatsappConfigFromEnv } from "../channels/whatsapp.js";

/**
 * Connections to outside services, per business: every business keeps its
 * own rows in its own integrations table. Each provider has its own check: Telegram
 * and Claude validate the token against the real API and start working at
 * once; WhatsApp and Instagram get an inbound webhook with its own secret;
 * Google Calendar gets a private iCal feed; the outgoing webhook posts CRM
 * events to any URL (Make, Zapier, n8n, 1C).
 */

type Check = { ok: boolean; detail: string };

/** Network calls, swapped out in tests. */
export const deps = {
  async checkTelegram(token: string): Promise<Check> {
    const r = await fetch(`https://api.telegram.org/bot${token}/getMe`, { signal: AbortSignal.timeout(8000) }).catch(() => null);
    if (!r) return { ok: false, detail: "Could not reach api.telegram.org. Check the server's internet access." };
    const body = (await r.json().catch(() => ({}))) as { ok?: boolean; result?: { username?: string }; description?: string };
    return body.ok ? { ok: true, detail: `Bot @${body.result?.username} is answering clients` } : { ok: false, detail: body.description ?? `Telegram answered ${r.status}` };
  },
  async checkClaude(key: string): Promise<Check> {
    try {
      await new Anthropic({ apiKey: key, maxRetries: 0, timeout: 10_000 }).models.list({ limit: 1 });
      return { ok: true, detail: `Claude (${config.AI_MODEL}) writes the replies` };
    } catch (e) {
      return { ok: false, detail: e instanceof Anthropic.AuthenticationError ? "The API key was not accepted" : (e as Error).message.slice(0, 200) };
    }
  },
  async checkGemini(key: string): Promise<Check> {
    try {
      const response = await createGeminiInteraction(key, {
        input: "Reply with exactly: Gemini API connection works.",
        store: false,
      });
      const answer = geminiInteractionText(response);
      if (!answer) return { ok: false, detail: "Google accepted the key but returned no test reply" };
      return { ok: true, detail: `Live Gemini API reply received (${response.model ?? config.GEMINI_MODEL}): ${answer.slice(0, 80)}` };
    } catch (e) {
      return { ok: false, detail: (e as Error).message.slice(0, 200) };
    }
  },
  async post(url: string, body: unknown, secret: string): Promise<Check> {
    const r = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", "x-voronix-secret": secret },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(8000),
    });
    return r.ok ? { ok: true, detail: `Delivered, ${url} answered ${r.status}` } : { ok: false, detail: `${url} answered ${r.status}` };
  },
  startTelegram,
};

/** Running Telegram bots, one per business that connected one, with the token each one reads. */
const telegrams = new Map<string, { token: string; stop: () => Promise<void> }>();
/** Sender of WhatsApp replies, started once for the whole server when the Meta variables are set. */
let whatsapp: { stop: () => Promise<void> } | null = null;

/**
 * The other business whose bot already reads this token. Telegram allows one
 * reader per token: a second getUpdates loop gets 409 Conflict.
 */
function telegramTakenBy(token: string, tenantId: string): string | null {
  for (const [id, bot] of telegrams) if (bot.token === token && id !== tenantId) return id;
  return null;
}

const TELEGRAM_TAKEN = "This bot is already connected to another business. Disconnect it there first.";

/** Starts, replaces or stops the bot of the current business. A token another business already runs is not started twice. */
async function setTelegram(token: string | null): Promise<boolean> {
  const t = requireTenant();
  const takenBy = token ? telegramTakenBy(token, t.id) : null;
  await telegrams.get(t.id)?.stop().catch(() => {});
  telegrams.delete(t.id);
  if (takenBy) {
    logger.warn({ business: t.id, running_for: takenBy }, "telegram token already in use by another business, not started");
    return false;
  }
  if (token) telegrams.set(t.id, { token, ...deps.startTelegram(token, t) });
  return true;
}

/** Stops everything running for the current business (its Telegram bot, AI keys): the business is being deleted. */
export async function forgetBusiness(): Promise<void> {
  await setTelegram(null);
  setBusinessKey(requireTenant().id, null);
  setBusinessGeminiKey(requireTenant().id, null);
}

function setClaudeKey(key: string | null) {
  setBusinessKey(requireTenant().id, key);
}

const newSecret = () => randomBytes(18).toString("base64url");
const mask = (s: string | null) => (s ? `••••${s.slice(-4)}` : "");

export interface IntegrationView extends Provider {
  enabled: boolean;
  status: "off" | "connected" | "error";
  status_detail: string;
  settings: Record<string, string>;
  secret_hint: string;
  /** Secrets we generated for the other side to send back (webhook header, calendar token). Tokens the owner typed in are never shown. */
  shared_secret: string;
  checked_at: string | null;
  /** Connected through an environment variable, not from this page. */
  from_env: boolean;
}

/** Every provider with its state. Secrets are never returned in full. */
export async function listView(): Promise<IntegrationView[]> {
  const rows = new Map((await listIntegrations(pool)).map((r) => [r.provider, r]));
  // Kaspi Pay only works in Kazakhstan: offered to tenge businesses, or to one that already connected it.
  const offered = PROVIDERS.filter((p) => p.id !== "kaspi" || requireTenant().currency === "KZT" || rows.has("kaspi"));
  return offered.map((p) => {
    const r = rows.get(p.id);
    // AI replies are included with the platform key; a business may still connect its own.
    const env = !r && p.id === "claude" && !!config.ANTHROPIC_API_KEY;
    return {
      ...p,
      enabled: r?.enabled ?? env,
      status: r?.status ?? (env ? "connected" : "off"),
      status_detail: r?.status_detail ?? (env ? "Included: Claude writes the replies on the VoroniX key" : ""),
      settings: r?.settings ?? {},
      secret_hint: mask(r?.secret ?? null),
      shared_secret: r?.enabled && !p.fields.some((f) => f.secret) ? (r.secret ?? "") : "",
      checked_at: r?.checked_at ?? null,
      from_env: env,
    };
  });
}

const view = async (id: string) => (await listView()).find((v) => v.id === id)!;

function provider(id: string): Provider {
  const p = PROVIDERS.find((x) => x.id === id);
  if (!p) throw notFound("Integration");
  return p;
}

/** Saves the fields from the card, checks them and switches the service on. */
export async function connect(id: string, input: { secret?: string; settings?: Record<string, string> }): Promise<IntegrationView> {
  const p = provider(id);
  const old = await getIntegration(pool, id);
  const settings: Record<string, string> = {};
  for (const f of p.fields.filter((f) => !f.secret)) {
    const v = (input.settings?.[f.key] ?? old?.settings[f.key] ?? "").trim();
    if (f.required && !v) throw badRequest(`${f.label} is required`);
    if (v) settings[f.key] = v.slice(0, 300);
  }
  const secretField = p.fields.find((f) => f.secret);
  const secret = input.secret?.trim() || old?.secret || (secretField ? null : newSecret());
  if (secretField?.required && !secret) throw badRequest(`${secretField.label} is required`);

  let check = await run(p, settings, secret);
  if (id === "telegram" && check.ok && telegramTakenBy(secret!, requireTenant().id)) check = { ok: false, detail: TELEGRAM_TAKEN };
  await saveIntegration(pool, { provider: id, enabled: check.ok, settings, secret, status: check.ok ? "connected" : "error", status_detail: check.detail });
  if (id === "telegram") await setTelegram(check.ok ? secret : null);
  if (id === "claude") setClaudeKey(check.ok ? secret : null);
  if (id === "gemini") {
    const tenantId = requireTenant().id;
    setBusinessGeminiKey(tenantId, check.ok ? secret : null);
    if (check.ok) {
      const current = await getSettings(pool);
      await saveSettings(pool, { ...current, ai_engine: "gemini" });
    }
  }
  logger.info({ provider: id, ok: check.ok }, "integration connected");
  return view(id);
}

/** Runs the provider's check again with the saved settings. */
export async function test(id: string): Promise<IntegrationView> {
  const p = provider(id);
  const row = await getIntegration(pool, id);
  if (!row) throw badRequest("Connect the service first");
  const check = await run(p, row.settings, row.secret);
  await saveIntegration(pool, { ...row, status: check.ok ? "connected" : "error", status_detail: check.detail });
  return view(id);
}

export async function disconnect(id: string): Promise<IntegrationView> {
  provider(id);
  await deleteIntegration(pool, id);
  if (id === "telegram") await setTelegram(null);
  if (id === "claude") setClaudeKey(null);
  if (id === "gemini") {
    const tenantId = requireTenant().id;
    setBusinessGeminiKey(tenantId, null);
    const current = await getSettings(pool);
    if (current.ai_engine === "gemini") await saveSettings(pool, { ...current, ai_engine: "voronix" });
  }
  return view(id);
}

async function run(p: Provider, settings: Record<string, string>, secret: string | null): Promise<Check> {
  try {
    switch (p.id) {
      case "telegram":
        return await deps.checkTelegram(secret!);
      case "claude":
        return await deps.checkClaude(secret!);
      case "gemini":
        return await deps.checkGemini(secret!);
      case "whatsapp":
      case "instagram":
        return { ok: true, detail: `Waiting for messages at /api/channels/${requireTenant().id}/${p.id}/inbound` };
      case "google_calendar":
        return { ok: true, detail: "Calendar feed is ready. Add it in Google Calendar by URL." };
      case "kaspi":
        return { ok: true, detail: "Saved. Payment buttons stay in test mode until the Kaspi Pay contract is active." };
      case "webhook":
        if (!/^https?:\/\//.test(settings.url ?? "")) return { ok: false, detail: "The URL must start with https://" };
        return await deps.post(settings.url, { event: "test", at: new Date().toISOString(), data: { message: "VoroniX webhook works" } }, secret!);
    }
    return { ok: false, detail: "Unknown provider" };
  } catch (e) {
    return { ok: false, detail: (e as Error).message.slice(0, 200) };
  }
}


/** Secret the inbound webhook of a messenger expects in x-channel-secret, if it was connected here. */
export async function channelSecret(messenger: string): Promise<string | null> {
  const row = await getIntegration(pool, messenger.toLowerCase());
  return row?.enabled ? row.secret : null;
}

/** Feed token for the calendar URL. */
export async function calendarToken(): Promise<string | null> {
  const row = await getIntegration(pool, "google_calendar");
  return row?.enabled ? row.secret : null;
}

/** Starts what every business had connected before the restart and forwards CRM events to their outgoing webhooks. */
export async function bootIntegrations(): Promise<void> {
  await forEachTenant(
    async (t) => {
      const rows = await listIntegrations(pool).catch(() => [] as IntegrationRow[]);
      const tg = rows.find((r) => r.provider === "telegram" && r.enabled);
      if (tg?.secret && !(await setTelegram(tg.secret))) await saveIntegration(pool, { ...tg, enabled: false, status: "error", status_detail: TELEGRAM_TAKEN });
      const cl = rows.find((r) => r.provider === "claude" && r.enabled);
      if (cl?.secret) setClaudeKey(cl.secret);
      const gem = rows.find((r) => r.provider === "gemini" && r.enabled);
      if (gem?.secret) setBusinessGeminiKey(t.id, gem.secret);
    },
    (t, err) => logger.error({ err, business: t.id }, "could not start integrations"),
  );
  bus.on("event", forwardDomainEvent);
  const wa = whatsappConfigFromEnv();
  if (wa && !whatsapp) whatsapp = startWhatsApp(wa);
}

export async function stopIntegrations(): Promise<void> {
  bus.off("event", forwardDomainEvent);
  await Promise.all([...telegrams.values()].map((b) => b.stop().catch(() => {})));
  await whatsapp?.stop();
  whatsapp = null;
  telegrams.clear();
}

/** Runs in the context of the business that published the event, so it reads that business's webhook. */
async function forwardDomainEvent(e: BusEvent) {
  if (e.type !== "domain" || !e.tenant) return;
  const row = await getIntegration(pool, "webhook").catch(() => null);
  if (!row?.enabled || !row.settings.url) return;
  const wanted = (row.settings.events ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  if (wanted.length && !wanted.includes(e.name)) return;
  deps.post(row.settings.url, { event: e.name, at: new Date().toISOString(), data: e.data }, row.secret ?? "").catch((err) => logger.warn({ err }, "webhook delivery failed"));
}
