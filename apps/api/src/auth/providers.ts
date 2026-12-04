/* ---------------------------------------------------------------------------
 * Sign-in with Apple, Microsoft and a phone number (SMS code).
 *
 * Apple and Microsoft use the same OpenID Connect code flow as Google (see
 * auth.service.ts googleStart/googleCallback). Each one is off until its keys
 * are set on the server; the sign-in page then shows "not available yet".
 *
 *  Apple:     https://developer.apple.com/documentation/sign_in_with_apple
 *  Microsoft: https://learn.microsoft.com/entra/identity-platform/v2-protocols-oidc
 *  Phone:     our own one-time codes, sent by SMS through SMS_GATEWAY (below)
 * ------------------------------------------------------------------------- */
import { createHash, createPrivateKey, randomInt, sign, timingSafeEqual } from "node:crypto";
import type { Response } from "express";
import { config } from "../config.js";
import { pool, tx } from "../db/pool.js";
import { HttpError } from "../lib/errors.js";
import { logger } from "../lib/logger.js";
import { isKnownTimezone } from "../tenancy/tenants.js";
import * as repo from "./auth.repo.js";
import { createAccount, newToken, normEmail, readCookie, startSession } from "./auth.service.js";

export type OidcProvider = "apple" | "microsoft";

export const appleEnabled = () => !!(config.APPLE_SERVICE_ID && config.APPLE_TEAM_ID && config.APPLE_KEY_ID && config.APPLE_PRIVATE_KEY);
export const microsoftEnabled = () => !!(config.MICROSOFT_CLIENT_ID && config.MICROSOFT_CLIENT_SECRET);
export const phoneEnabled = () =>
  config.SMS_GATEWAY === "android"
    ? !!(config.SMS_GATEWAY_URL && config.SMS_GATEWAY_TOKEN)
    : config.SMS_GATEWAY === "twilio" && !!(config.TWILIO_ACCOUNT_SID && config.TWILIO_AUTH_TOKEN && config.TWILIO_FROM);
export const providerEnabled = (p: OidcProvider) => (p === "apple" ? appleEnabled() : microsoftEnabled());

const cookieName = (p: OidcProvider) => `vx_oauth_${p}`;
const cookiePath = (p: OidcProvider) => `/api/auth/${p}`;
const redirectUri = (p: OidcProvider) => `${config.APP_URL}/api/auth/${p}/callback`;

interface Claims {
  iss: string;
  aud: string | string[];
  sub: string;
  exp: number;
  nonce?: string;
  email?: string;
  email_verified?: boolean | string;
  name?: string;
  tid?: string;
  oid?: string;
}

/** Apple's client secret is a short JWT signed with the team's private key (ES256). */
export function appleClientSecret(now = Math.floor(Date.now() / 1000)): string {
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const head = b64({ alg: "ES256", kid: config.APPLE_KEY_ID });
  const body = b64({ iss: config.APPLE_TEAM_ID, iat: now, exp: now + 300, aud: "https://appleid.apple.com", sub: config.APPLE_SERVICE_ID });
  const key = createPrivateKey(config.APPLE_PRIVATE_KEY!.replace(/\\n/g, "\n"));
  const sig = sign("sha256", Buffer.from(`${head}.${body}`), { key, dsaEncoding: "ieee-p1363" });
  return `${head}.${body}.${sig.toString("base64url")}`;
}

/** Network calls, swapped out in tests. */
export const providerDeps = {
  async exchange(p: OidcProvider, code: string): Promise<{ id_token?: string }> {
    const url = p === "apple" ? "https://appleid.apple.com/auth/token" : "https://login.microsoftonline.com/common/oauth2/v2.0/token";
    const body = new URLSearchParams({
      code,
      client_id: p === "apple" ? config.APPLE_SERVICE_ID! : config.MICROSOFT_CLIENT_ID!,
      client_secret: p === "apple" ? appleClientSecret() : config.MICROSOFT_CLIENT_SECRET!,
      redirect_uri: redirectUri(p),
      grant_type: "authorization_code",
    });
    const r = await fetch(url, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body, signal: AbortSignal.timeout(10_000) });
    if (!r.ok) throw new Error(`${p} answered ${r.status}`);
    return (await r.json()) as { id_token?: string };
  },
};

/** First step: remember state and nonce in a short cookie and send the browser to Apple or Microsoft. */
export function providerStart(p: OidcProvider, res: Response, prefs: { timezone?: string; currency?: string }): string {
  const state = newToken();
  const nonce = newToken();
  const prod = config.NODE_ENV === "production";
  res.cookie(cookieName(p), Buffer.from(JSON.stringify({ state, nonce, ...prefs })).toString("base64url"), {
    httpOnly: true,
    // Apple sends the browser back with a cross-site POST (form_post), which carries only SameSite=None cookies.
    sameSite: p === "apple" && prod ? "none" : "lax",
    secure: prod,
    path: cookiePath(p),
    maxAge: 10 * 60_000,
  });
  if (p === "apple") {
    const q = new URLSearchParams({ client_id: config.APPLE_SERVICE_ID!, redirect_uri: redirectUri(p), response_type: "code", response_mode: "form_post", scope: "name email", state, nonce });
    return `https://appleid.apple.com/auth/authorize?${q}`;
  }
  const q = new URLSearchParams({ client_id: config.MICROSOFT_CLIENT_ID!, redirect_uri: redirectUri(p), response_type: "code", response_mode: "query", scope: "openid email profile", state, nonce, prompt: "select_account" });
  return `https://login.microsoftonline.com/common/oauth2/v2.0/authorize?${q}`;
}

/** The ID token comes straight from the provider's token endpoint over HTTPS; we still check issuer, audience, expiry and nonce. */
function readIdToken(p: OidcProvider, idToken: string, nonce: string): Claims {
  const part = idToken.split(".")[1];
  if (!part) throw new Error("Malformed ID token");
  const c = JSON.parse(Buffer.from(part, "base64url").toString("utf8")) as Claims;
  const aud = p === "apple" ? config.APPLE_SERVICE_ID : config.MICROSOFT_CLIENT_ID;
  const okIss = p === "apple" ? c.iss === "https://appleid.apple.com" : !!c.tid && c.iss === `https://login.microsoftonline.com/${c.tid}/v2.0`;
  if (!okIss) throw new Error("Wrong token issuer");
  if (Array.isArray(c.aud) ? !c.aud.includes(aud!) : c.aud !== aud) throw new Error("Token is for another app");
  if (!c.exp || c.exp * 1000 < Date.now()) throw new Error("Token expired");
  if (c.nonce !== nonce) throw new Error("Nonce does not match");
  if (!c.sub) throw new Error("Token has no subject");
  return c;
}

async function prefsOf(saved: { timezone?: string; currency?: string }) {
  return {
    timezone: saved.timezone && (await isKnownTimezone(saved.timezone)) ? saved.timezone : "UTC",
    currency: /^[A-Z]{3}$/.test(saved.currency ?? "") ? saved.currency! : "USD",
  };
}

/** Opens a business for someone who signed in for the first time, and ties the identity to them. */
async function openFor(provider: repo.IdentityProvider, subject: string, who: { email: string; name: string; verified: boolean }, saved: { timezone?: string; currency?: string }) {
  const first = who.name.split(" ")[0].slice(0, 40) || "My";
  const { user } = await createAccount({
    business_name: `${first}'s business`,
    full_name: who.name.slice(0, 80) || first,
    email: who.email,
    password: null,
    verified: who.verified,
    ...(await prefsOf(saved)),
  });
  await repo.linkIdentity(pool, user.id, provider, subject);
  return user;
}

/**
 * Second step: the provider sent the browser back (Microsoft with a GET, Apple
 * with a POST). Signs in, links, or opens a new business. Returns where to send the browser.
 */
export async function providerCallback(
  p: OidcProvider,
  res: Response,
  q: { code?: string; state?: string; error?: string; user?: string },
  cookieHeader: string | undefined,
  userAgent: string,
): Promise<string> {
  const fail = (code: string) => `/app#signin?error=${p}_${code}`;
  const raw = readCookie(cookieHeader, cookieName(p));
  res.clearCookie(cookieName(p), { path: cookiePath(p) });
  if (q.error) return fail("cancelled");
  if (!raw || !q.code || !q.state) return fail("failed");
  let saved: { state: string; nonce: string; timezone?: string; currency?: string };
  try {
    saved = JSON.parse(Buffer.from(raw, "base64url").toString("utf8"));
  } catch {
    return fail("failed");
  }
  if (saved.state !== q.state) return fail("failed");

  let c: Claims;
  try {
    c = readIdToken(p, (await providerDeps.exchange(p, q.code)).id_token ?? "", saved.nonce);
  } catch (err) {
    logger.warn({ err, provider: p }, "provider sign-in failed");
    return fail("failed");
  }

  // Microsoft's "sub" differs per app; tid:oid is the person's stable id in their directory.
  const subject = p === "microsoft" && c.tid && c.oid ? `${c.tid}:${c.oid}` : c.sub;
  let user = await repo.findUserByIdentity(pool, p, subject);
  if (!user) {
    if (!c.email || !c.email.includes("@")) return fail("no_email");
    const email = normEmail(c.email);
    // Apple proves the address; Microsoft's email claim is not proven, so it never takes over an existing account.
    const proven = p === "apple" && (c.email_verified === true || c.email_verified === "true");
    const byEmail = await repo.findUserByEmail(pool, email);
    if (byEmail) {
      if (!proven) return fail("email_taken");
      await tx((db) => repo.linkIdentityToEmailOwner(db, byEmail.id, p, subject, !!byEmail.email_verified_at));
      user = byEmail;
    } else {
      // Apple sends the person's name only the first time, as a JSON form field "user".
      let name = c.name ?? "";
      if (p === "apple" && q.user) {
        try {
          const n = (JSON.parse(q.user) as { name?: { firstName?: string; lastName?: string } }).name;
          name = [n?.firstName, n?.lastName].filter(Boolean).join(" ");
        } catch {
          /* no name: fall back to the email */
        }
      }
      user = await openFor(p, subject, { email, name: name.trim() || email.split("@")[0], verified: proven }, saved);
    }
  }
  await repo.touchLogin(pool, user.id);
  await startSession(res, user.id, true, userAgent);
  return "/app";
}

/* ---------------------------------------------------------------------------
 * Phone number: our server makes a 6-digit code, keeps only its hash for 10
 * minutes and checks it itself. Only the delivery of the SMS goes outside,
 * through the gateway set by SMS_GATEWAY:
 *  - "android": our own Android phone with a SIM card runs a gateway app; we
 *    POST {to, text} to SMS_GATEWAY_URL with SMS_GATEWAY_TOKEN.
 *  - "twilio": Twilio's Messages API only carries the text
 *    (https://www.twilio.com/docs/messaging/api/message-resource).
 * ------------------------------------------------------------------------- */

const CODE_MINUTES = 10;
const MAX_TRIES = 5;

/** "+1 (555) 123-4567" → "+15551234567". Returns null when it cannot be an international number. */
export function normPhone(raw: string): string | null {
  const digits = raw.replace(/[\s().-]/g, "");
  const p = digits.startsWith("+") ? digits : `+${digits}`;
  return /^\+[1-9]\d{7,14}$/.test(p) ? p : null;
}

const codeHash = (phone: string, code: string) => createHash("sha256").update(`${phone}:${code}`).digest("hex");

/** Network call, swapped out in tests. */
export const smsDeps = {
  async send(to: string, text: string): Promise<void> {
    const timeout = AbortSignal.timeout(10_000);
    let r: globalThis.Response;
    if (config.SMS_GATEWAY === "android") {
      r = await fetch(config.SMS_GATEWAY_URL!, {
        method: "POST",
        headers: { authorization: `Bearer ${config.SMS_GATEWAY_TOKEN}`, "content-type": "application/json" },
        body: JSON.stringify({ to, text }),
        signal: timeout,
      });
    } else {
      r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${config.TWILIO_ACCOUNT_SID}/Messages.json`, {
        method: "POST",
        headers: {
          authorization: `Basic ${Buffer.from(`${config.TWILIO_ACCOUNT_SID}:${config.TWILIO_AUTH_TOKEN}`).toString("base64")}`,
          "content-type": "application/x-www-form-urlencoded",
        },
        body: new URLSearchParams({ To: to, From: config.TWILIO_FROM!, Body: text }),
        signal: timeout,
      });
    }
    if (!r.ok) throw new Error(`SMS gateway answered ${r.status}`);
  },
};

class Brake {
  private hits = new Map<string, { n: number; until: number }>();
  constructor(private max: number, private windowMs = 15 * 60_000) {}
  take(key: string): boolean {
    const now = Date.now();
    const h = this.hits.get(key);
    const cur = h && h.until > now ? h : { n: 0, until: now + this.windowMs };
    if (cur.n >= this.max) return false;
    this.hits.set(key, { n: cur.n + 1, until: cur.until });
    if (this.hits.size > 10_000) for (const [k, v] of this.hits) if (v.until <= now) this.hits.delete(k);
    return true;
  }
}
const codesPerPhone = new Brake(3);
const codesPerIp = new Brake(10);
const checksPerPhone = new Brake(10);

const off = () => new HttpError(503, "Phone sign-in is not available yet. Use your email instead.", "phone_off");
const badPhone = () => new HttpError(400, "Enter your phone number with the country code, for example +1 555 123 4567.", "invalid_phone");

export async function phoneStart(raw: string, ip: string): Promise<void> {
  if (!phoneEnabled()) throw off();
  const phone = normPhone(raw);
  if (!phone) throw badPhone();
  if (!codesPerIp.take(ip) || !codesPerPhone.take(phone)) throw new HttpError(429, "Too many codes requested. Try again in 15 minutes.", "too_many_attempts");
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  await pool.query(
    `INSERT INTO public.phone_codes (phone, code_hash, expires_at) VALUES ($1, $2, now() + make_interval(mins => $3))
     ON CONFLICT (phone) DO UPDATE SET code_hash = EXCLUDED.code_hash, attempts = 0, created_at = now(), expires_at = EXCLUDED.expires_at`,
    [phone, codeHash(phone, code), CODE_MINUTES],
  );
  try {
    await smsDeps.send(phone, `${code} is your VoroniX code. It expires in ${CODE_MINUTES} minutes. Do not share it.`);
  } catch (err) {
    logger.error({ err }, "SMS code was not sent");
    throw new HttpError(503, "We could not send the code. Check the number and try again.", "sms_send_failed");
  }
}

export async function phoneVerify(res: Response, input: { phone: string; code: string; timezone?: string; currency?: string }, userAgent: string) {
  if (!phoneEnabled()) throw off();
  const phone = normPhone(input.phone);
  if (!phone) throw badPhone();
  if (!checksPerPhone.take(phone)) throw new HttpError(429, "Too many attempts. Ask for a new code in 15 minutes.", "too_many_attempts");
  if (!(await takeCode(phone, input.code))) throw new HttpError(400, "The code is wrong or expired.", "bad_code");

  return signInPhone(res, phone, input, userAgent);
}

/** Signs in the owner of a proven number, opening a business the first time. */
async function signInPhone(res: Response, phone: string, input: { timezone?: string; currency?: string }, userAgent: string) {
  let user = await repo.findUserByIdentity(pool, "phone", phone);
  if (!user) {
    // The account needs an email address; a reserved .invalid one is never mailed (RFC 2606).
    const email = `phone-${phone.slice(1)}@phone.invalid`;
    const nameTail = phone.slice(-4);
    user = await openFor("phone", phone, { email, name: `Owner ${nameTail}`, verified: false }, input);
  }
  await repo.touchLogin(pool, user.id);
  await startSession(res, user.id, true, userAgent);
  const r = await pool.query<{ business_id: string }>(`SELECT business_id FROM public.users WHERE user_id = $1`, [user.id]);
  return { user, business: await repo.getBusiness(pool, r.rows[0].business_id) };
}

/** True once per code: a right code is deleted, a wrong one counts an attempt; after 5 the code is dead. */
async function takeCode(phone: string, code: string): Promise<boolean> {
  const { rows } = await pool.query<{ code_hash: string }>(
    `UPDATE public.phone_codes SET attempts = attempts + 1 WHERE phone = $1 AND expires_at > now() AND attempts < $2 RETURNING code_hash`,
    [phone, MAX_TRIES],
  );
  if (!rows[0]) return false;
  const ok = timingSafeEqual(Buffer.from(rows[0].code_hash), Buffer.from(codeHash(phone, code)));
  if (ok) await pool.query(`DELETE FROM public.phone_codes WHERE phone = $1`, [phone]);
  return ok;
}

/* ---------------------------------------------------------------------------
 * Phone number through our own Telegram bot (free). The browser gets a random
 * token and opens t.me/<bot>?start=<token>; the person presses "Share my phone
 * number" (KeyboardButton request_contact, https://core.telegram.org/bots/api#keyboardbutton);
 * Telegram hands the bot the number of that very account; the browser, which
 * keeps asking /auth/telegram/poll, is then signed in. Same account as SMS:
 * both use the identity ("phone", +number).
 * ------------------------------------------------------------------------- */

export const telegramEnabled = () => !!(config.TELEGRAM_LOGIN_BOT_TOKEN && config.TELEGRAM_LOGIN_BOT_NAME && config.TELEGRAM_LOGIN_SECRET);
const TG_MINUTES = 10;
const sha = (s: string) => createHash("sha256").update(s).digest("hex");

/** Network call, swapped out in tests. */
export const telegramDeps = {
  async call(method: string, body: Record<string, unknown>): Promise<void> {
    const r = await fetch(`https://api.telegram.org/bot${config.TELEGRAM_LOGIN_BOT_TOKEN}/${method}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    });
    if (!r.ok) throw new Error(`Telegram answered ${r.status} to ${method}`);
  },
};

let webhookSet = false;
/** Points the bot at this server once per process (setWebhook with our secret header). */
async function ensureWebhook() {
  if (webhookSet) return;
  await telegramDeps.call("setWebhook", {
    url: `${config.APP_URL}/api/auth/telegram/webhook`,
    secret_token: config.TELEGRAM_LOGIN_SECRET,
    allowed_updates: ["message"],
  });
  webhookSet = true;
}

const tgOff = () => new HttpError(503, "Telegram sign-in is not available yet. Use your email instead.", "telegram_off");
const tgStarts = new Brake(10);

export async function telegramStart(ip: string, prefs: { timezone?: string; currency?: string }) {
  if (!telegramEnabled()) throw tgOff();
  if (!tgStarts.take(ip)) throw new HttpError(429, "Too many requests. Try again in 15 minutes.", "too_many_attempts");
  try {
    await ensureWebhook();
  } catch (err) {
    logger.error({ err }, "Telegram webhook was not set");
    throw new HttpError(503, "Telegram is not answering. Try again in a minute.", "telegram_failed");
  }
  const token = newToken(); // 43 characters of A-Z a-z 0-9 _ -, what a start link allows (up to 64)
  await pool.query(
    `INSERT INTO public.telegram_logins (token_hash, timezone, currency, expires_at) VALUES ($1, $2, $3, now() + make_interval(mins => $4))`,
    [sha(token), prefs.timezone ?? null, /^[A-Z]{3}$/.test(prefs.currency ?? "") ? prefs.currency : null, TG_MINUTES],
  );
  await pool.query(`DELETE FROM public.telegram_logins WHERE expires_at < now() - interval '1 hour'`);
  return { token, url: `https://t.me/${config.TELEGRAM_LOGIN_BOT_NAME}?start=${token}` };
}

interface TgMessage {
  chat: { id: number; type?: string };
  from?: { id: number };
  text?: string;
  contact?: { phone_number: string; user_id?: number };
}

/** Telegram calls this for every message to the bot. Answers 200 even for messages it ignores, so Telegram does not resend them. */
export async function telegramWebhook(secretHeader: string | undefined, update: { message?: TgMessage }): Promise<boolean> {
  const want = config.TELEGRAM_LOGIN_SECRET ?? "";
  const got = secretHeader ?? "";
  if (!telegramEnabled() || got.length !== want.length || !timingSafeEqual(Buffer.from(got), Buffer.from(want))) return false;
  const m = update.message;
  if (!m || m.chat.type && m.chat.type !== "private") return true;
  const say = (text: string, extra: Record<string, unknown> = {}) => telegramDeps.call("sendMessage", { chat_id: m.chat.id, text, ...extra }).catch((err) => logger.warn({ err }, "Telegram reply failed"));

  const start = /^\/start ([A-Za-z0-9_-]{20,64})$/.exec(m.text ?? "");
  if (start) {
    const r = await pool.query(`UPDATE public.telegram_logins SET chat_id = $2 WHERE token_hash = $1 AND expires_at > now() AND phone IS NULL`, [sha(start[1]), m.chat.id]);
    if (!r.rowCount) await say("This sign-in link has expired. Go back to VoroniX and press \"Continue with phone number\" again.");
    else
      await say("To sign in to VoroniX, share your phone number with the button below.", {
        reply_markup: { keyboard: [[{ text: "Share my phone number", request_contact: true }]], resize_keyboard: true, one_time_keyboard: true },
      });
    return true;
  }
  if (m.contact) {
    // Only the person's own number: a shared contact of someone else has another user_id.
    if (!m.from || m.contact.user_id !== m.from.id) {
      await say("Please share your own number with the button, not a contact.");
      return true;
    }
    const phone = normPhone(m.contact.phone_number);
    const r = phone
      ? await pool.query(
          `UPDATE public.telegram_logins SET phone = $2 WHERE token_hash = (
             SELECT token_hash FROM public.telegram_logins WHERE chat_id = $1 AND phone IS NULL AND expires_at > now() ORDER BY created_at DESC LIMIT 1)`,
          [m.chat.id, phone],
        )
      : { rowCount: 0 };
    await say(r.rowCount ? "Done. Go back to VoroniX in your browser: you are signed in." : "This sign-in has expired. Start again from VoroniX.", { reply_markup: { remove_keyboard: true } });
    return true;
  }
  await say("This bot signs you in to VoroniX. Open VoroniX and press \"Continue with phone number\".");
  return true;
}

/** The browser asks until the bot got the number. Signs in once, then the token is gone. */
export async function telegramPoll(res: Response, token: string, userAgent: string) {
  if (!telegramEnabled()) throw tgOff();
  const { rows } = await pool.query<{ phone: string | null; timezone: string | null; currency: string | null; live: boolean }>(
    `SELECT phone, timezone, currency, expires_at > now() AS live FROM public.telegram_logins WHERE token_hash = $1`,
    [sha(token)],
  );
  const row = rows[0];
  if (!row || (!row.live && !row.phone)) throw new HttpError(400, "This sign-in has expired. Try again.", "telegram_expired");
  if (!row.phone) return { done: false as const };
  const taken = await pool.query(`DELETE FROM public.telegram_logins WHERE token_hash = $1 AND phone IS NOT NULL`, [sha(token)]);
  if (!taken.rowCount) throw new HttpError(400, "This sign-in was already used.", "telegram_expired");
  const out = await signInPhone(res, row.phone, { timezone: row.timezone ?? undefined, currency: row.currency ?? undefined }, userAgent);
  return { done: true as const, ...out };
}
