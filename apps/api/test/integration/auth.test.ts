// Accounts: sign up, sign in, sessions, password reset by email, Google
// sign-in, and the API locked without a session.
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../../src/app.js";
import { config } from "../../src/config.js";
import { pool } from "../../src/db/pool.js";
import { hashPassword, verifyPassword } from "../../src/auth/password.js";
import { googleDeps } from "../../src/auth/auth.service.js";
import { appleClientSecret, providerDeps, smsDeps, telegramDeps } from "../../src/auth/providers.js";
import { generateKeyPairSync } from "node:crypto";
import { outbox } from "../../src/lib/mailer.js";
import { freshDb, signUp, verifyToken } from "./helpers.js";

const app = createApp();
const owner = { business_name: "Fade Studio", full_name: "Jordan Lee", email: "Jordan@Example.com", password: "correct horse 42", timezone: "America/New_York", currency: "USD", country: "US" };
const cookieOf = (r: request.Response, name = "vx_session") =>
  ((r.headers["set-cookie"] as unknown as string[] | undefined) ?? []).map((c) => c.split(";")[0]).find((c) => c.startsWith(`${name}=`)) ?? "";

beforeAll(async () => {
  await freshDb();
  config.AUTH_REQUIRED = true;
});
afterAll(async () => {
  config.AUTH_REQUIRED = false;
  await pool.end();
});

describe("passwords", () => {
  it("hashes with a salt and verifies", async () => {
    const a = await hashPassword("secret-pass");
    const b = await hashPassword("secret-pass");
    expect(a).not.toBe(b);
    expect(a.startsWith("scrypt$")).toBe(true);
    expect(await verifyPassword("secret-pass", a)).toBe(true);
    expect(await verifyPassword("wrong-pass", a)).toBe(false);
  });
});

describe("accounts", () => {
  it("locks the API without a session but keeps health and sign-in open", async () => {
    await request(app).get("/api/bootstrap").expect(401);
    await request(app).get("/api/health").expect(200);
    await request(app).get("/api/auth/me").expect(401);
  });

  it("keeps a sign-up pending until the email is proven", async () => {
    const r = await request(app).post("/api/auth/register").send(owner).expect(202);
    expect(r.headers["set-cookie"]).toBeUndefined();
    expect(outbox.at(-1)).toMatchObject({ to: "jordan@example.com", subject: "Verify your VoroniX email" });
    expect((await pool.query(`SELECT 1 FROM users WHERE email = 'jordan@example.com'`)).rowCount).toBe(0);
    await request(app).post("/api/auth/login").send({ email: owner.email, password: owner.password }).expect(401);
    const bad = await request(app).post("/api/auth/register/verify").send({ token: "not-a-real-token-000000000000" }).expect(400);
    expect(bad.body.error).toBe("verification_link_invalid");
  });

  it("signs up a business and its owner, and starts a session", async () => {
    const r = await signUp(app, owner);
    expect(r.body.user).toMatchObject({ email: "jordan@example.com", full_name: "Jordan Lee", role: "owner" });
    expect(r.body.business).toMatchObject({ name: "Fade Studio", timezone: "America/New_York", currency: "USD", country: "US" });
    expect(r.body.user.password_hash).toBeUndefined();
    const set = String(r.headers["set-cookie"]?.[0]);
    expect(set).toMatch(/vx_session=/);
    expect(set).toMatch(/HttpOnly/i);
    expect(set).toMatch(/SameSite=Lax/i);
    await request(app).get("/api/bootstrap").set("Cookie", cookieOf(r)).expect(200);
  });

  it("stores only a hash of the password and of the session token", async () => {
    const { rows } = await pool.query(`SELECT password_hash FROM users WHERE email = 'jordan@example.com'`);
    expect(rows[0].password_hash).not.toContain(owner.password);
    const s = await pool.query(`SELECT token_hash FROM sessions`);
    expect(s.rows[0].token_hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("refuses a second account with the same email", async () => {
    const r = await request(app).post("/api/auth/register").send({ ...owner, email: "jordan@EXAMPLE.com" }).expect(409);
    expect(r.body.error).toBe("email_taken");
  });

  it("validates sign-up fields", async () => {
    const r = await request(app).post("/api/auth/register").send({ ...owner, email: "nope", password: "short", timezone: "Mars/Base" }).expect(400);
    expect(r.body.message).toMatch(/email/);
    expect(r.body.message).toMatch(/8 characters/);
    expect(r.body.message).toMatch(/time zone/);
  });

  it("signs in, reads the profile, and signs out", async () => {
    const r = await request(app).post("/api/auth/login").send({ email: " JORDAN@example.com ", password: owner.password }).expect(200);
    const cookie = cookieOf(r);
    const me = await request(app).get("/api/auth/me").set("Cookie", cookie).expect(200);
    expect(me.body.business.name).toBe("Fade Studio");
    await request(app).post("/api/auth/logout").set("Cookie", cookie).expect(204);
    await request(app).get("/api/auth/me").set("Cookie", cookie).expect(401);
  });

  it("without 'remember me' the cookie ends with the browser", async () => {
    const r = await request(app).post("/api/auth/login").send({ email: owner.email, password: owner.password, remember: false }).expect(200);
    expect(String(r.headers["set-cookie"]?.[0])).not.toMatch(/Max-Age|Expires/i);
  });

  it("gives the same answer for a wrong password and an unknown email", async () => {
    const a = await request(app).post("/api/auth/login").send({ email: owner.email, password: "wrong password" }).expect(401);
    const b = await request(app).post("/api/auth/login").send({ email: "nobody@example.com", password: "wrong password" }).expect(401);
    expect(a.body).toEqual(b.body);
  });

  it("slows down password guessing", async () => {
    for (let i = 0; i < 10; i++) await request(app).post("/api/auth/login").send({ email: "guess@example.com", password: `try-${i}` }).expect(401);
    const r = await request(app).post("/api/auth/login").send({ email: "guess@example.com", password: "try-x" }).expect(429);
    expect(r.body.error).toBe("too_many_attempts");
  });

  it("rejects an expired session", async () => {
    const r = await request(app).post("/api/auth/login").send({ email: owner.email, password: owner.password }).expect(200);
    await pool.query(`UPDATE sessions SET created_at = now() - interval '2 days', expires_at = now() - interval '1 second'`);
    await request(app).get("/api/bootstrap").set("Cookie", cookieOf(r)).expect(401);
  });
});

describe("password reset by email", () => {
  const linkToken = () => /#reset=([\w-]+)/.exec(outbox.at(-1)?.text ?? "")?.[1] ?? "";

  it("answers the same for a known and an unknown address, and mails only the known one", async () => {
    const before = outbox.length;
    const a = await request(app).post("/api/auth/forgot").send({ email: "nobody@example.com" }).expect(202);
    expect(outbox.length).toBe(before);
    const b = await request(app).post("/api/auth/forgot").send({ email: "JORDAN@example.com" }).expect(202);
    expect(a.body).toEqual(b.body);
    expect(outbox.length).toBe(before + 1);
    expect(outbox.at(-1)).toMatchObject({ to: "jordan@example.com", subject: "Set a new VoroniX password" });
    expect(outbox.at(-1)!.html).toContain("Set a new password");
    const { rows } = await pool.query(`SELECT token_hash FROM password_resets`);
    expect(rows[0].token_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(rows[0].token_hash).not.toContain(linkToken());
  });

  it("sets the new password once, signs out other browsers and signs this one in", async () => {
    const old = cookieOf(await request(app).post("/api/auth/login").send({ email: owner.email, password: owner.password }).expect(200));
    const token = linkToken();
    expect((await request(app).post("/api/auth/reset/check").send({ token }).expect(200)).body).toEqual({ valid: true });
    const r = await request(app).post("/api/auth/reset").send({ token, password: "brand new pass 7" }).expect(200);
    expect(r.body.business.name).toBe("Fade Studio");
    await request(app).get("/api/bootstrap").set("Cookie", cookieOf(r)).expect(200);
    await request(app).get("/api/bootstrap").set("Cookie", old).expect(401);
    await request(app).post("/api/auth/login").send({ email: owner.email, password: owner.password }).expect(401);
    await request(app).post("/api/auth/login").send({ email: owner.email, password: "brand new pass 7" }).expect(200);
    const again = await request(app).post("/api/auth/reset").send({ token, password: "another pass 8" }).expect(400);
    expect(again.body.error).toBe("reset_link_invalid");
    expect((await request(app).post("/api/auth/reset/check").send({ token }).expect(200)).body).toEqual({ valid: false });
    owner.password = "brand new pass 7";
  });

  it("refuses an expired link", async () => {
    await request(app).post("/api/auth/forgot").send({ email: owner.email }).expect(202);
    const token = linkToken();
    await pool.query(`UPDATE password_resets SET created_at = now() - interval '2 hours', expires_at = now() - interval '1 hour' WHERE used_at IS NULL`);
    await request(app).post("/api/auth/reset").send({ token, password: "too late pass 9" }).expect(400);
  });
});

describe("Continue with Google", () => {
  let claims: Record<string, unknown> = {};
  const idToken = (c: Record<string, unknown>) => `e30.${Buffer.from(JSON.stringify(c)).toString("base64url")}.sig`;

  beforeAll(() => {
    config.GOOGLE_CLIENT_ID = "test-client.apps.googleusercontent.com";
    config.GOOGLE_CLIENT_SECRET = "test-secret";
    googleDeps.exchange = async () => ({ id_token: idToken(claims) });
  });
  afterAll(() => {
    config.GOOGLE_CLIENT_ID = undefined;
    config.GOOGLE_CLIENT_SECRET = undefined;
  });

  /** Runs the redirect dance; `tamper` changes what Google "sends back". */
  async function signInWithGoogle(person: Record<string, unknown>, tamper: { state?: string } = {}) {
    const start = await request(app).get("/api/auth/google/start?tz=Asia/Singapore&currency=SGD").expect(302);
    const url = new URL(start.headers.location);
    expect(url.origin + url.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth");
    expect(url.searchParams.get("scope")).toBe("openid email profile");
    const oauth = cookieOf(start, "vx_oauth");
    const saved = JSON.parse(Buffer.from(oauth.split("=")[1], "base64url").toString());
    claims = { iss: "https://accounts.google.com", aud: config.GOOGLE_CLIENT_ID, exp: Math.floor(Date.now() / 1000) + 600, nonce: saved.nonce, email_verified: true, ...person };
    return request(app)
      .get(`/api/auth/google/callback?code=abc&state=${tamper.state ?? url.searchParams.get("state")}`)
      .set("Cookie", oauth)
      .expect(302);
  }

  it("is offered only when the keys are set", async () => {
    expect((await request(app).get("/api/auth/config").expect(200)).body).toMatchObject({ google: true });
  });

  it("opens a new business for a new person, in the time zone and currency of the browser", async () => {
    const r = await signInWithGoogle({ sub: "g-100", email: "Mei@Example.com", name: "Mei Tan", given_name: "Mei" });
    expect(r.headers.location).toBe("/app");
    const me = await request(app).get("/api/auth/me").set("Cookie", cookieOf(r)).expect(200);
    expect(me.body.user).toMatchObject({ email: "mei@example.com", full_name: "Mei Tan" });
    expect(me.body.business).toMatchObject({ name: "Mei's business", timezone: "Asia/Singapore", currency: "SGD" });
  });

  it("signs the same person in again without a second business, also when Google sends email_verified as a string", async () => {
    const r = await signInWithGoogle({ sub: "g-100", email: "mei@example.com", name: "Mei Tan", email_verified: "true" });
    expect(r.headers.location).toBe("/app");
    const { rows } = await pool.query(`SELECT COUNT(*)::int AS n FROM users WHERE email = 'mei@example.com'`);
    expect(rows[0].n).toBe(1);
  });

  it("refuses a forged state and an unverified Google email", async () => {
    expect((await signInWithGoogle({ sub: "g-200", email: "x@example.com" }, { state: "forged" })).headers.location).toBe("/app#signin?error=google_failed");
    expect((await signInWithGoogle({ sub: "g-201", email: "y@example.com", email_verified: false })).headers.location).toBe("/app#signin?error=google_unverified");
  });

  it("an unproven sign-up does not block the real owner of the address", async () => {
    await request(app).post("/api/auth/register").send({ ...owner, email: "victim@example.com", business_name: "Squatter" }).expect(202);
    const squatterLink = verifyToken("victim@example.com");
    const r = await signInWithGoogle({ sub: "g-300", email: "victim@example.com", name: "Real Owner" });
    expect(r.headers.location).toBe("/app");
    await request(app).post("/api/auth/login").send({ email: "victim@example.com", password: owner.password }).expect(401);
    const { rows } = await pool.query(`SELECT password_hash, google_sub, email_verified_at FROM users WHERE email = 'victim@example.com'`);
    expect(rows[0]).toMatchObject({ password_hash: null, google_sub: "g-300" });
    expect(rows[0].email_verified_at).not.toBeNull();
    // The unproven sign-up can no longer create a second account for this address.
    await request(app).post("/api/auth/register/verify").send({ token: squatterLink }).expect(409);
  });
});

describe("Continue with Apple and Microsoft", () => {
  let claims: Record<string, unknown> = {};
  const idToken = (c: Record<string, unknown>) => `e30.${Buffer.from(JSON.stringify(c)).toString("base64url")}.sig`;

  beforeAll(() => {
    Object.assign(config, {
      APPLE_SERVICE_ID: "com.voronix.signin",
      APPLE_TEAM_ID: "TEAM123456",
      APPLE_KEY_ID: "KEY1234567",
      APPLE_PRIVATE_KEY: generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
      MICROSOFT_CLIENT_ID: "ms-client-id",
      MICROSOFT_CLIENT_SECRET: "ms-secret",
    });
    providerDeps.exchange = async () => ({ id_token: idToken(claims) });
  });
  afterAll(() => {
    for (const k of ["APPLE_SERVICE_ID", "APPLE_TEAM_ID", "APPLE_KEY_ID", "APPLE_PRIVATE_KEY", "MICROSOFT_CLIENT_ID", "MICROSOFT_CLIENT_SECRET"] as const) config[k] = undefined;
  });

  async function startWith(p: "apple" | "microsoft") {
    const start = await request(app).get(`/api/auth/${p}/start?tz=Asia/Tokyo&currency=JPY`).expect(302);
    const url = new URL(start.headers.location);
    const oauth = cookieOf(start, `vx_oauth_${p}`);
    const saved = JSON.parse(Buffer.from(oauth.split("=")[1], "base64url").toString());
    return { url, oauth, nonce: saved.nonce as string, state: url.searchParams.get("state")! };
  }
  async function apple(person: Record<string, unknown>, form: Record<string, string> = {}) {
    const s = await startWith("apple");
    expect(s.url.origin + s.url.pathname).toBe("https://appleid.apple.com/auth/authorize");
    expect(s.url.searchParams.get("response_mode")).toBe("form_post");
    claims = { iss: "https://appleid.apple.com", aud: "com.voronix.signin", exp: Math.floor(Date.now() / 1000) + 600, nonce: s.nonce, ...person };
    return request(app).post("/api/auth/apple/callback").type("form").set("Cookie", s.oauth).send({ code: "abc", state: s.state, ...form }).expect(303);
  }
  async function microsoft(person: Record<string, unknown>) {
    const s = await startWith("microsoft");
    expect(s.url.origin + s.url.pathname).toBe("https://login.microsoftonline.com/common/oauth2/v2.0/authorize");
    const tid = "9188040d-6c67-4c5b-b112-36a304b66dad";
    claims = { iss: `https://login.microsoftonline.com/${tid}/v2.0`, aud: "ms-client-id", tid, exp: Math.floor(Date.now() / 1000) + 600, nonce: s.nonce, ...person };
    return request(app).get(`/api/auth/microsoft/callback?code=abc&state=${s.state}`).set("Cookie", s.oauth).expect(302);
  }

  it("reports both as available and signs Apple's client secret with ES256", async () => {
    expect((await request(app).get("/api/auth/config").expect(200)).body).toMatchObject({ apple: true, microsoft: true, phone: false });
    const [head, body, sig] = appleClientSecret(1_700_000_000).split(".");
    expect(JSON.parse(Buffer.from(head, "base64url").toString())).toEqual({ alg: "ES256", kid: "KEY1234567" });
    expect(JSON.parse(Buffer.from(body, "base64url").toString())).toMatchObject({ iss: "TEAM123456", aud: "https://appleid.apple.com", sub: "com.voronix.signin" });
    expect(Buffer.from(sig, "base64url")).toHaveLength(64);
  });

  it("Apple: opens a business with the name Apple sends once, then signs the same person in again", async () => {
    const r = await apple({ sub: "a-1", email: "Kenji@icloud.com", email_verified: "true" }, { user: JSON.stringify({ name: { firstName: "Kenji", lastName: "Sato" } }) });
    expect(r.headers.location).toBe("/app");
    const me = await request(app).get("/api/auth/me").set("Cookie", cookieOf(r)).expect(200);
    expect(me.body.user).toMatchObject({ email: "kenji@icloud.com", full_name: "Kenji Sato" });
    expect(me.body.business).toMatchObject({ name: "Kenji's business", timezone: "Asia/Tokyo", currency: "JPY" });
    expect((await apple({ sub: "a-1", email: "kenji@icloud.com", email_verified: true })).headers.location).toBe("/app");
    expect((await pool.query(`SELECT COUNT(*)::int AS n FROM users WHERE email = 'kenji@icloud.com'`)).rows[0].n).toBe(1);
  });

  it("Microsoft: new person gets a business, but an unproven email never takes over an existing account", async () => {
    const r = await microsoft({ sub: "m-sub", oid: "oid-1", email: "ana@contoso.com", name: "Ana Cruz" });
    expect(r.headers.location).toBe("/app");
    expect((await request(app).get("/api/auth/me").set("Cookie", cookieOf(r)).expect(200)).body.user).toMatchObject({ email: "ana@contoso.com", full_name: "Ana Cruz" });
    expect((await microsoft({ sub: "m-x", oid: "oid-2", email: "kenji@icloud.com", name: "Not Kenji" })).headers.location).toBe("/app#signin?error=microsoft_email_taken");
  });

  it("refuses a forged state, a wrong issuer and a token for another app", async () => {
    const s = await startWith("microsoft");
    claims = { iss: "https://login.microsoftonline.com/x/v2.0", tid: "x", aud: "ms-client-id", sub: "s", exp: Math.floor(Date.now() / 1000) + 600, nonce: s.nonce };
    expect((await request(app).get(`/api/auth/microsoft/callback?code=abc&state=forged`).set("Cookie", s.oauth)).headers.location).toBe("/app#signin?error=microsoft_failed");
    expect((await apple({ sub: "a-9", email: "z@icloud.com", iss: "https://evil.example" })).headers.location).toBe("/app#signin?error=apple_failed");
    expect((await apple({ sub: "a-9", email: "z@icloud.com", aud: "other.app" })).headers.location).toBe("/app#signin?error=apple_failed");
  });
});

describe("Continue with phone number", () => {
  const sent: { to: string; text: string }[] = [];
  const lastCode = () => /^(\d{6}) /.exec(sent.at(-1)!.text)![1];
  beforeAll(() => {
    Object.assign(config, { SMS_GATEWAY: "android", SMS_GATEWAY_URL: "http://phone.local/send", SMS_GATEWAY_TOKEN: "t" });
    smsDeps.send = async (to, text) => void sent.push({ to, text });
  });
  afterAll(() => {
    for (const k of ["SMS_GATEWAY", "SMS_GATEWAY_URL", "SMS_GATEWAY_TOKEN"] as const) config[k] = undefined;
  });

  it("sends our own code, signs in with it once, and keeps one account per number", async () => {
    expect((await request(app).get("/api/auth/config").expect(200)).body).toMatchObject({ phone: true });
    await request(app).post("/api/auth/phone/start").send({ phone: "+1 (555) 201-3344" }).expect(202);
    expect(sent.at(-1)!.to).toBe("+15552013344");
    const code = lastCode();
    const wrong = code === "000000" ? "111111" : "000000";
    await request(app).post("/api/auth/phone/verify").send({ phone: "+15552013344", code: wrong }).expect(400);
    const r = await request(app).post("/api/auth/phone/verify").send({ phone: "+1 555 201 3344", code, timezone: "America/Chicago", currency: "USD" }).expect(200);
    expect(r.body.business).toMatchObject({ timezone: "America/Chicago" });
    await request(app).get("/api/auth/me").set("Cookie", cookieOf(r)).expect(200);
    // A used code does not work twice; a new code signs the same person in.
    await request(app).post("/api/auth/phone/verify").send({ phone: "+15552013344", code }).expect(400);
    await request(app).post("/api/auth/phone/start").send({ phone: "+15552013344" }).expect(202);
    await request(app).post("/api/auth/phone/verify").send({ phone: "+15552013344", code: lastCode() }).expect(200);
    expect((await pool.query(`SELECT COUNT(*)::int AS n FROM user_identities WHERE provider = 'phone' AND subject = '+15552013344'`)).rows[0].n).toBe(1);
  });

  it("kills a code after 5 wrong tries and keeps only its hash", async () => {
    await request(app).post("/api/auth/phone/start").send({ phone: "+6591234567" }).expect(202);
    const code = lastCode();
    const { rows } = await pool.query(`SELECT code_hash FROM phone_codes WHERE phone = '+6591234567'`);
    expect(rows[0].code_hash).not.toContain(code);
    const wrong = code === "000000" ? "111111" : "000000";
    for (let i = 0; i < 5; i++) await request(app).post("/api/auth/phone/verify").send({ phone: "+6591234567", code: wrong }).expect(400);
    await request(app).post("/api/auth/phone/verify").send({ phone: "+6591234567", code }).expect(400);
  });

  it("refuses a bad number and is off without a gateway", async () => {
    await request(app).post("/api/auth/phone/start").send({ phone: "12345" }).expect(400);
    config.SMS_GATEWAY = undefined;
    expect((await request(app).post("/api/auth/phone/start").send({ phone: "+15552013344" }).expect(503)).body).toMatchObject({ error: "phone_off" });
    config.SMS_GATEWAY = "android";
  });
});

describe("Continue with phone number through our Telegram bot", () => {
  const calls: { method: string; body: Record<string, unknown> }[] = [];
  const hook = (message: Record<string, unknown>, secret = "tg-secret-0123456789") =>
    request(app).post("/api/auth/telegram/webhook").set("X-Telegram-Bot-Api-Secret-Token", secret).send({ update_id: 1, message });
  beforeAll(() => {
    Object.assign(config, { TELEGRAM_LOGIN_BOT_TOKEN: "123:abc", TELEGRAM_LOGIN_BOT_NAME: "VoronixLoginBot", TELEGRAM_LOGIN_SECRET: "tg-secret-0123456789" });
    telegramDeps.call = async (method, body) => void calls.push({ method, body });
  });
  afterAll(() => {
    for (const k of ["TELEGRAM_LOGIN_BOT_TOKEN", "TELEGRAM_LOGIN_BOT_NAME", "TELEGRAM_LOGIN_SECRET"] as const) config[k] = undefined;
  });

  it("signs in with the number the person shares in the bot, into the same account as SMS", async () => {
    expect((await request(app).get("/api/auth/config").expect(200)).body).toMatchObject({ telegram: true });
    const s = await request(app).post("/api/auth/telegram/start").send({ timezone: "Asia/Seoul", currency: "KRW" }).expect(200);
    expect(calls[0]).toMatchObject({ method: "setWebhook", body: { secret_token: "tg-secret-0123456789" } });
    expect(s.body.url).toBe(`https://t.me/VoronixLoginBot?start=${s.body.token}`);
    expect((await request(app).post("/api/auth/telegram/poll").send({ token: s.body.token }).expect(200)).body).toEqual({ done: false });

    await hook({ chat: { id: 77, type: "private" }, from: { id: 77 }, text: `/start ${s.body.token}` }).expect(200);
    expect(JSON.stringify(calls.at(-1)!.body)).toContain('"request_contact":true');
    // A forged call without the secret changes nothing; someone else's contact is refused.
    await hook({ chat: { id: 77 }, from: { id: 77 }, contact: { phone_number: "15552013344", user_id: 77 } }, "wrong-secret-000000").expect(401);
    await hook({ chat: { id: 77, type: "private" }, from: { id: 77 }, contact: { phone_number: "15550000000", user_id: 99 } }).expect(200);
    expect((await request(app).post("/api/auth/telegram/poll").send({ token: s.body.token }).expect(200)).body).toEqual({ done: false });

    // Telegram sends the number without "+": this is the number the SMS test signed up.
    await hook({ chat: { id: 77, type: "private" }, from: { id: 77 }, contact: { phone_number: "15552013344", user_id: 77 } }).expect(200);
    const r = await request(app).post("/api/auth/telegram/poll").send({ token: s.body.token }).expect(200);
    expect(r.body.done).toBe(true);
    await request(app).get("/api/auth/me").set("Cookie", cookieOf(r)).expect(200);
    expect((await pool.query(`SELECT COUNT(*)::int AS n FROM user_identities WHERE subject = '+15552013344'`)).rows[0].n).toBe(1);
    // The token works once.
    await request(app).post("/api/auth/telegram/poll").send({ token: s.body.token }).expect(400);
  });
});
