import express, { Router } from "express";
import { dashboardOf, pagesOf, permissionsOf } from "../auth/rbac-policy.js";
import { z } from "zod";
import { config } from "../config.js";
import * as auth from "../auth/auth.service.js";
import { deleteAccount, deletionScope } from "../auth/account.js";
import * as providers from "../auth/providers.js";
import { reportAction, type ActionReport } from "../lib/voronixai-events.js";

export const authRouter = Router();

const email = z.string().trim().max(254).email("enter a valid email");
const password = z.string().min(8, "use at least 8 characters").max(200);
const timezone = z
  .string()
  .max(64)
  .refine((tz) => {
    try {
      new Intl.DateTimeFormat("en", { timeZone: tz });
      return true;
    } catch {
      return false;
    }
  }, "unknown time zone");
const currency = z.string().regex(/^[A-Z]{3}$/);

const RegisterBody = z.object({
  business_name: z.string().trim().min(1, "enter your business name").max(80),
  business_type: z.string().trim().max(60).optional(),
  full_name: z.string().trim().min(1, "enter your name").max(80),
  email,
  password,
  country: z.string().regex(/^[A-Z]{2}$/).optional(),
  timezone: timezone.default("UTC"),
  currency: currency.default("USD"),
});
const LoginBody = z.object({ email, password: z.string().min(1).max(200), remember: z.boolean().default(true) });
const ForgotBody = z.object({ email });
// sign_in false: the browser is already signed in as someone else (an owner opening
// an invite link to test it), so the password is set without taking over that session.
const ResetBody = z.object({ token: z.string().min(20).max(100), password, sign_in: z.boolean().optional() });
const TokenBody = z.object({ token: z.string().min(20).max(100) });


/** Runs a sign-in step and tells VoroniX.ai how it ended, for success and for failure. Never changes the result. */
async function reported<T>(action: string, who: ActionReport["actor"], business: string | null, run: () => Promise<T>, after?: (out: T) => Partial<ActionReport>): Promise<T> {
  const started = Date.now();
  try {
    const out = await run();
    reportAction({ action, status: 200, ms: Date.now() - started, actor: who, business, ...(after ? after(out) : {}) });
    return out;
  } catch (err) {
    const status = typeof (err as { status?: unknown }).status === "number" ? (err as { status: number }).status : 500;
    reportAction({ action: action === "auth.login" ? "auth.login_failed" : action, status, ms: Date.now() - started, actor: who, business });
    throw err;
  }
}

/** What the sign-in page may offer on this server. */
authRouter.get("/auth/config", (_req, res) => {
  res.json({
    google: auth.googleEnabled(),
    apple: providers.appleEnabled(),
    microsoft: providers.microsoftEnabled(),
    phone: providers.phoneEnabled(),
    telegram: providers.telegramEnabled(),
    support_email: config.SUPPORT_EMAIL ?? null,
  });
});

authRouter.post("/auth/register", async (req, res) => {
  const body = RegisterBody.parse(req.body);
  await reported("auth.register_requested", { email: body.email, name: body.full_name }, body.business_name, () => auth.register(body, req.ip ?? ""));
  res.status(202).json({ ok: true });
});

authRouter.post("/auth/register/verify", async (req, res) => {
  const body = TokenBody.parse(req.body);
  const out = await reported("auth.account_created", {}, null, () => auth.verifySignup(res, body.token, req.get("user-agent") ?? ""), (o) => ({
    status: 201,
    actor: { email: o.user.email, name: o.user.full_name, role: o.user.role },
    business: o.business.name,
  }));
  res.status(201).json(out);
});

authRouter.post("/auth/login", async (req, res) => {
  const body = LoginBody.parse(req.body);
  res.json(
    await reported("auth.login", { email: body.email }, null, () => auth.login(res, body, req.ip ?? "", req.get("user-agent") ?? ""), (o) => ({
      actor: { email: o.user.email, name: o.user.full_name, role: o.user.role },
      business: o.business?.name ?? null,
    })),
  );
});

authRouter.post("/auth/logout", async (req, res) => {
  const who = (await auth.sessionFor(req).catch(() => null))?.found ?? null;
  await auth.logout(res, req);
  reportAction({ action: "auth.logout", status: 204, actor: who ? { email: who.user.email, name: who.user.full_name, role: who.user.role } : {}, business: who?.business.name ?? null });
  res.status(204).end();
});

/** What "Delete my account" would remove, for the confirmation dialog. */
authRouter.get("/auth/account/deletion", async (req, res) => {
  res.json(await deletionScope(req));
});

/** Deletes the signed-in account (and the business, for its last owner). The email typed again confirms it. */
authRouter.delete("/auth/account", async (req, res) => {
  const body = z.object({ confirm_email: z.string().trim().max(254) }).parse(req.body ?? {});
  const who = (await auth.sessionFor(req).catch(() => null))?.found ?? null;
  const out = await deleteAccount(req, res, body.confirm_email);
  reportAction({ action: "auth.account_deleted", status: 200, actor: who ? { email: who.user.email, name: who.user.full_name, role: who.user.role } : {}, business: who?.business.name ?? null });
  res.json(out);
});

authRouter.get("/auth/me", async (req, res) => {
  const found = (await auth.sessionFor(req))?.found;
  if (!found) {
    res.status(401).json({ error: "unauthorized", message: "Please sign in." });
    return;
  }
  // Every account this browser is signed in to, for the account switcher.
  const accounts = (await auth.sessionsOf(req.headers.cookie)).map(({ found: f }) => ({
    id: f.user.id,
    email: f.user.email,
    full_name: f.user.full_name,
    role: f.user.role,
    business: f.business?.name ?? null,
  }));
  // What this role may do and open: the web app builds its menu from these, the server checks the same matrix.
  const role = found.user.role;
  res.json({ ...found, accounts, user: { ...found.user, permissions: permissionsOf(role), pages: pagesOf(role), dashboard: dashboardOf(role) } });
});

/** Always 202, whether or not the address has an account. */
authRouter.post("/auth/forgot", async (req, res) => {
  const { email: forgotEmail } = ForgotBody.parse(req.body);
  await auth.requestReset(forgotEmail, req.ip ?? "");
  reportAction({ action: "auth.password_reset_requested", status: 202, actor: { email: forgotEmail } });
  res.status(202).json({ ok: true });
});

authRouter.post("/auth/reset/check", async (req, res) => {
  res.json({ valid: await auth.resetLinkIsLive(TokenBody.parse(req.body).token) });
});

authRouter.post("/auth/reset", async (req, res) => {
  const body = ResetBody.parse(req.body);
  res.json(await auth.resetPassword(res, body.token, body.password, req.get("user-agent") ?? "", body.sign_in !== false));
});

authRouter.get("/auth/google/start", (req, res) => {
  if (!auth.googleEnabled()) {
    res.redirect(302, "/app#signin?error=google_off");
    return;
  }
  const tz = typeof req.query.tz === "string" ? req.query.tz.slice(0, 64) : undefined;
  const cur = typeof req.query.currency === "string" ? req.query.currency.slice(0, 3) : undefined;
  res.redirect(302, auth.googleStart(res, { timezone: tz, currency: cur }));
});

authRouter.get("/auth/google/callback", async (req, res) => {
  const q = req.query as Record<string, string | undefined>;
  res.redirect(302, await auth.googleCallback(res, q, req.headers.cookie, req.get("user-agent") ?? ""));
});

/* Apple and Microsoft: same two steps as Google. Apple comes back with a form POST. */
const prefs = (q: Record<string, unknown>) => ({
  timezone: typeof q.tz === "string" ? q.tz.slice(0, 64) : undefined,
  currency: typeof q.currency === "string" ? q.currency.slice(0, 3) : undefined,
});
for (const p of ["apple", "microsoft"] as const) {
  authRouter.get(`/auth/${p}/start`, (req, res) => {
    if (!providers.providerEnabled(p)) {
      res.redirect(302, `/app#signin?error=${p}_off`);
      return;
    }
    res.redirect(302, providers.providerStart(p, res, prefs(req.query)));
  });
}
authRouter.get("/auth/microsoft/callback", async (req, res) => {
  const q = req.query as Record<string, string | undefined>;
  res.redirect(302, await providers.providerCallback("microsoft", res, q, req.headers.cookie, req.get("user-agent") ?? ""));
});
authRouter.post("/auth/apple/callback", express.urlencoded({ extended: false, limit: "20kb" }), async (req, res) => {
  const b = (req.body ?? {}) as Record<string, string | undefined>;
  // 303 turns the POST into a GET of the app page.
  res.redirect(303, await providers.providerCallback("apple", res, b, req.headers.cookie, req.get("user-agent") ?? ""));
});

const PhoneStartBody = z.object({ phone: z.string().trim().min(7).max(24) });
const PhoneVerifyBody = z.object({
  phone: z.string().trim().min(7).max(24),
  code: z.string().regex(/^\d{4,8}$/, "enter the code from the SMS"),
  timezone: timezone.optional(),
  currency: currency.optional(),
});
authRouter.post("/auth/phone/start", async (req, res) => {
  await providers.phoneStart(PhoneStartBody.parse(req.body).phone, req.ip ?? "");
  res.status(202).json({ ok: true });
});
authRouter.post("/auth/phone/verify", async (req, res) => {
  res.json(await providers.phoneVerify(res, PhoneVerifyBody.parse(req.body), req.get("user-agent") ?? ""));
});

const TelegramStartBody = z.object({ timezone: timezone.optional(), currency: currency.optional() });
authRouter.post("/auth/telegram/start", async (req, res) => {
  res.json(await providers.telegramStart(req.ip ?? "", TelegramStartBody.parse(req.body ?? {})));
});
authRouter.post("/auth/telegram/poll", async (req, res) => {
  res.json(await providers.telegramPoll(res, z.object({ token: z.string().regex(/^[A-Za-z0-9_-]{20,64}$/) }).parse(req.body).token, req.get("user-agent") ?? ""));
});
authRouter.post("/auth/telegram/webhook", async (req, res) => {
  const ok = await providers.telegramWebhook(req.get("x-telegram-bot-api-secret-token"), req.body ?? {});
  res.status(ok ? 200 : 401).end();
});
