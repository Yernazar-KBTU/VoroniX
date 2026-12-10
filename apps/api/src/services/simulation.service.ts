// Live simulation for demos: many virtual clients write to the business's chats
// the way real people do (a question, a day, a time, a name and a phone), and the
// AI administrator answers and books them. Everything goes through the same path
// as a real messenger message (receiveInbound -> runner.replyTo), so the chats,
// the calendar and the dashboards fill up live over Server-Sent Events.
//
// Virtual clients are marked by external_user_id "sim_...". The WhatsApp and
// Telegram forwarders only send to "wa_" and "tg_" ids, so nothing leaves the CRM.

import { pool, tx } from "../db/pool.js";
import type { ChatMessage, Conversation, Messenger } from "../domain/types.js";
import { logger } from "../lib/logger.js";
import { bus } from "../realtime/bus.js";
import { listServices } from "../repositories/catalog.repo.js";
import { requireTenant, withTenant, type Tenant } from "../tenancy/context.js";
import { replyTo } from "../ai/runner.js";
import { getOrThrow, receiveInbound } from "./conversation.service.js";

export const SIM_PREFIX = "sim_";
export const MAX_CLIENTS = 100;

type Lang = "ru" | "kk" | "en";
type Outcome = "booked" | "handoff" | "no_answer" | "gave_up" | "stopped" | "error";

export interface SimEvent {
  at: string;
  who: string;
  messenger: Messenger;
  kind: "start" | "booked" | "handoff" | "fail" | "retry";
  text: string;
}

export interface SimStatus {
  id: string;
  running: boolean;
  started_at: string;
  finished_at: string | null;
  total: number;
  arrived: number;
  in_dialog: number;
  booked: number;
  handoff: number;
  failed: number;
  retries: number;
  messages: number;
  avg_reply_ms: number | null;
  p95_reply_ms: number | null;
  events: SimEvent[];
}

interface Run {
  seed: number;
  status: SimStatus;
  latencies: number[];
  stop: boolean;
}

const runs = new Map<string, Run>();

/* ---------- people ---------- */

const FIRST = ["Айгерим", "Данияр", "Аружан", "Нурлан", "Мадина", "Ерлан", "Камила", "Тимур", "Асель", "Арман", "Дана", "Санжар", "Алина", "Бекзат", "Жанель", "Руслан", "Томирис", "Алихан", "Сабина", "Ильяс", "Айдана", "Максат", "Диана", "Олжас", "Мирас", "Анель", "Еркебулан", "Лаура", "Азамат", "Инкар"];
const MESSENGERS: Messenger[] = ["WhatsApp", "WhatsApp", "Telegram", "Telegram", "Instagram"];

const pick = <T>(xs: readonly T[]): T => xs[Math.floor(Math.random() * xs.length)]!;
const between = (a: number, b: number) => a + Math.random() * (b - a);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** A made-up number for this run: +7 700 RRR NN NN, where RRR changes every run and NNNN is the client. */
const phoneFor = (runSeed: number, i: number) => {
  const n = String(i).padStart(4, "0");
  return `+7 700 ${String(runSeed).padStart(3, "0")} ${n.slice(0, 2)} ${n.slice(2)}`;
};

const LINES: Record<Lang, { ask: (s: string) => string[]; day: string[]; take: (t: string) => string[]; first: string[]; me: (n: string, p: string) => string[] }> = {
  ru: {
    ask: (s) => [`Здравствуйте! Сколько стоит ${s.toLowerCase()}?`, `Добрый день, какая цена на ${s.toLowerCase()}?`, `Привет) ${s} сколько стоит?`, `Здравствуйте, хочу записаться на ${s.toLowerCase()}. Сколько это стоит?`],
    day: ["Можно завтра вечером?", "А завтра утром есть время?", "Послезавтра после обеда можно?", "Можно завтра днём?", "Послезавтра вечером есть?"],
    take: (t) => [`Давайте в ${t}`, `${t} подойдёт`, `Хорошо, в ${t}`, `Запишите на ${t}, пожалуйста`],
    first: ["Давайте первое время", "Первое подойдёт"],
    me: (n, p) => [`${n}, ${p}`, `Меня зовут ${n}, номер ${p}`, `Меня зовут ${n}, ${p}`],
  },
  kk: {
    ask: (s) => [`Сәлеметсіз бе! ${s} қанша тұрады?`, `Сәлем, ${s.toLowerCase()} бағасы қанша?`],
    day: ["Ертең кешке бола ма?", "Ертең түстен кейін бола ма?"],
    take: (t) => [`${t} болады`, `${t} жазыңызшы`],
    first: ["Біріншісі болады"],
    me: (n, p) => [`Атым ${n}, ${p}`, `${n}, нөмірім ${p}`],
  },
  en: {
    ask: (s) => [`Hi! How much is ${s.toLowerCase()}?`, `Hello, what's the price for ${s.toLowerCase()}?`],
    day: ["Can I come tomorrow evening?", "Is tomorrow afternoon free?"],
    take: (t) => [`${t} works for me`, `Let's do ${t}`],
    first: ["The first time works"],
    me: (n, p) => [`I'm ${n}, ${p}`, `${n}, my number is ${p}`],
  },
};

const ASKS_NAME = /(зовут|ваше имя|имя и|имя,|номер телефона|ваш телефон|атыңыз|есіміңіз|нөміріңіз|your name|name and|phone number)/i;
const ASKS_DAY = /(какой день|на какой|когда вам|удобно|қай күн|қашан|which day|what day|when would)/i;
const TIMES = /\b(?:[01]?\d|2[0-3]):[0-5]\d\b/g;

/* ---------- one client ---------- */

function lastAi(c: Conversation, after: number): ChatMessage | undefined {
  return c.messages.filter((m) => m.id > after && m.from === "ai").at(-1);
}

const booked = (c: Conversation) => Boolean(c.appointment_id) || c.stage === "Booked" || c.stage === "Paid";

async function waitForReply(convId: string, after: number, timeoutMs: number): Promise<Conversation | null> {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    await sleep(250);
    const c = await getOrThrow(convId).catch(() => null);
    if (!c) return null;
    if (lastAi(c, after) || booked(c) || c.needs_human || !c.ai_enabled) return c;
  }
  return null;
}

async function client(run: Run, i: number, services: string[], spreadMs: number): Promise<void> {
  const s = run.status;
  const lang: Lang = Math.random() < 0.12 ? "kk" : Math.random() < 0.06 ? "en" : "ru";
  const L = LINES[lang];
  const name = pick(FIRST);
  const phone = phoneFor(run.seed, i);
  const messenger = pick(MESSENGERS);
  const uid = `${SIM_PREFIX}${s.id}_${i}`;
  const log = (kind: SimEvent["kind"], text: string) => {
    s.events.unshift({ at: new Date().toISOString(), who: name, messenger, kind, text });
    s.events.length = Math.min(s.events.length, 40);
  };

  // People do not all arrive at once: a wave with random gaps.
  let entered = false;
  await sleep(Math.round(between(0, spreadMs)));
  if (run.stop) return finish("stopped");
  s.arrived += 1;
  s.in_dialog += 1;
  entered = true;
  log("start", "wrote to the chat");

  let convId = "";
  let lastSeen = 0;
  let gaveDay = false;
  let gaveName = 0;
  let picked = 0;
  const say = async (text: string): Promise<Conversation | null> => {
    const sent = performance.now();
    const { conversation } = await receiveInbound({ messenger, external_user_id: uid, name, text });
    convId = conversation.id;
    lastSeen = Math.max(0, ...conversation.messages.map((m) => m.id));
    s.messages += 1;
    if (conversation.ai_enabled) void replyTo(conversation.id);
    const c = await waitForReply(convId, lastSeen, 45_000);
    if (c && lastAi(c, lastSeen)) run.latencies.push(performance.now() - sent);
    return c;
  };

  function finish(o: Outcome) {
    if (entered) s.in_dialog = Math.max(0, s.in_dialog - 1);
    if (o === "booked") s.booked += 1;
    else if (o === "handoff") s.handoff += 1;
    else if (o !== "stopped") s.failed += 1;
  }

  try {
    let c = await say(pick(L.ask(pick(services))));
    for (let turn = 0; turn < 12; turn++) {
      if (!c) {
        log("fail", "AI did not answer in 45 s");
        return finish("no_answer");
      }
      if (booked(c)) {
        log("booked", c.appointment_id ?? "booked");
        return finish("booked");
      }
      if (c.needs_human || !c.ai_enabled) {
        log("handoff", "handed to the administrator");
        return finish("handoff");
      }
      if (run.stop) return finish("stopped");
      const reply = lastAi(c, lastSeen)?.text ?? "";
      // Typing like a person: a few seconds before the answer.
      await sleep(Math.round(between(1500, 4500)));
      const times = reply.match(TIMES) ?? [];
      let next: string;
      if (ASKS_NAME.test(reply) && gaveName < 3) {
        // Asked again: answer plainly, the way a person repeats themselves.
        next = gaveName === 0 ? pick(L.me(name, phone)) : gaveName === 1 ? name : `${name}, ${phone}`;
        gaveName += 1;
      } else if (times.length && !ASKS_NAME.test(reply)) {
        if (picked > 0) {
          s.retries += 1;
          log("retry", "the time was taken, picking another");
        }
        next = Math.random() < 0.25 ? pick(L.first) : pick(L.take(pick(times.slice(0, 3))));
        picked += 1;
      } else if (!gaveDay || ASKS_DAY.test(reply)) {
        next = pick(L.day);
        gaveDay = true;
      } else if (!gaveName) {
        next = pick(L.me(name, phone));
        gaveName = 1;
      } else {
        next = pick(L.day);
      }
      c = await say(next);
    }
    log("fail", "no booking after 12 messages");
    return finish("gave_up");
  } catch (err) {
    logger.warn({ err, uid }, "simulated client failed");
    log("fail", (err as Error).message.slice(0, 80));
    return finish("error");
  }
}

/* ---------- public API ---------- */

function percentile(xs: number[], p: number): number | null {
  if (!xs.length) return null;
  const sorted = [...xs].sort((a, b) => a - b);
  return Math.round(sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))]!);
}

export function simulationStatus(tenantId = requireTenant().id): SimStatus | null {
  const run = runs.get(tenantId);
  if (!run) return null;
  const xs = run.latencies;
  return { ...run.status, avg_reply_ms: xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null, p95_reply_ms: percentile(xs, 95), events: run.status.events.slice(0, 40) };
}

export async function startSimulation(opts: { clients: number; spreadSeconds: number }): Promise<SimStatus> {
  const tenant: Tenant = requireTenant();
  const prev = runs.get(tenant.id);
  if (prev?.status.running) return simulationStatus(tenant.id)!;
  const services = (await listServices(pool)).filter((x) => x.is_active).map((x) => x.name);
  if (!services.length) throw new Error("Add at least one service before running the simulation.");
  const id = Date.now().toString(36);
  const run: Run = {
    seed: Math.floor(Math.random() * 1000),
    stop: false,
    latencies: [],
    status: { id, running: true, started_at: new Date().toISOString(), finished_at: null, total: opts.clients, arrived: 0, in_dialog: 0, booked: 0, handoff: 0, failed: 0, retries: 0, messages: 0, avg_reply_ms: null, p95_reply_ms: null, events: [] },
  };
  runs.set(tenant.id, run);
  const spreadMs = opts.spreadSeconds * 1000;
  void withTenant(tenant, async () => {
    await Promise.allSettled(Array.from({ length: opts.clients }, (_, i) => client(run, i + 1, services, spreadMs)));
    run.status.running = false;
    run.status.in_dialog = 0;
    run.status.finished_at = new Date().toISOString();
    logger.info({ business: tenant.id, booked: run.status.booked, total: run.status.total }, "simulation finished");
  });
  return simulationStatus(tenant.id)!;
}

export function stopSimulation(): SimStatus | null {
  const run = runs.get(requireTenant().id);
  if (run) run.stop = true;
  return simulationStatus();
}

/**
 * Removes what the virtual clients left: their chats, their visits and their client
 * cards. A card is removed only when nothing real is attached to it, so a simulated
 * phone that matched a real client never deletes that client.
 */
export async function clearSimulation(): Promise<{ conversations: number; appointments: number; clients: number }> {
  const tenantId = requireTenant().id;
  if (runs.get(tenantId)?.status.running) throw new Error("Stop the simulation before clearing it.");
  const pattern = `${SIM_PREFIX}%`;
  const out = await tx(async (c) => {
    const appts = await c.query<{ id: string }>(
      `SELECT DISTINCT appointment_id AS id FROM conversations WHERE external_user_id LIKE $1 AND appointment_id IS NOT NULL`,
      [pattern],
    );
    const cl = await c.query<{ id: string }>(`SELECT DISTINCT client_id AS id FROM client_channels WHERE external_user_id LIKE $1`, [pattern]);
    const convs = await c.query(`DELETE FROM conversations WHERE external_user_id LIKE $1`, [pattern]);
    const ids = appts.rows.map((r) => r.id);
    const del = ids.length ? await c.query(`DELETE FROM appointments WHERE appointment_id = ANY($1) AND status <> 'Completed'`, [ids]) : { rowCount: 0 };
    await c.query(`DELETE FROM client_channels WHERE external_user_id LIKE $1`, [pattern]);
    const clientIds = cl.rows.map((r) => r.id);
    const gone = clientIds.length
      ? await c.query(
          `DELETE FROM clients k WHERE k.client_id = ANY($1)
             AND NOT EXISTS (SELECT 1 FROM client_channels ch WHERE ch.client_id = k.client_id)
             AND NOT EXISTS (SELECT 1 FROM appointments a WHERE a.client_id = k.client_id)
             AND NOT EXISTS (SELECT 1 FROM conversations v WHERE v.client_id = k.client_id)`,
          [clientIds],
        )
      : { rowCount: 0 };
    return { conversations: convs.rowCount ?? 0, appointments: del.rowCount ?? 0, clients: gone.rowCount ?? 0 };
  });
  runs.delete(tenantId);
  bus.changed("conversations", "appointments", "payments", "clients", "client_channels");
  return out;
}
