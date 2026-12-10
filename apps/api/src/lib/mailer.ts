import { config } from "../config.js";
import { logger } from "./logger.js";
import nodemailer from "nodemailer";

export interface Mail {
  to: string;
  subject: string;
  text: string;
  html: string;
}

/** Mail that was not sent because no provider is configured. Tests read it; it is capped so it cannot grow forever. */
export const outbox: Mail[] = [];

/** "VoroniX <hello@site.kz>" or "hello@site.kz" -> name and address. */
export function parseFrom(from: string): { name: string; email: string } {
  const m = /^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/.exec(from);
  return m ? { name: m[1].trim() || "VoroniX", email: m[2].trim() } : { name: "VoroniX", email: from.trim() };
}

/** Brevo's transactional email API: plain HTTPS, so it works where SMTP ports are blocked. */
async function sendBrevo(m: Mail): Promise<void> {
  const r = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: { "api-key": config.BREVO_API_KEY!, "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({ sender: parseFrom(config.MAIL_FROM), to: [{ email: m.to }], subject: m.subject, htmlContent: m.html, textContent: m.text }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!r.ok) throw new Error(`Brevo answered ${r.status}: ${(await r.text().catch(() => "")).slice(0, 200)}`);
}

const b64 = (s: string) => Buffer.from(s, "utf8").toString("base64");
/** A header word in UTF-8 that any mail client reads (RFC 2047). */
const word = (s: string) => (/^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${b64(s)}?=`);
const wrap = (s: string) => s.replace(/.{1,76}/g, "$&\r\n");

/** The letter as a MIME message (plain text + HTML), the form the Gmail API takes. */
export function mimeMessage(m: Mail, from: string): string {
  const f = parseFrom(from);
  const boundary = `vx_${Math.random().toString(36).slice(2)}`;
  return [
    `From: ${word(f.name)} <${f.email}>`,
    `To: ${m.to}`,
    `Subject: ${word(m.subject)}`,
    "MIME-Version: 1.0",
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    "",
    `--${boundary}`,
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    wrap(b64(m.text)),
    `--${boundary}`,
    "Content-Type: text/html; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    wrap(b64(m.html)),
    `--${boundary}--`,
    "",
  ].join("\r\n");
}

let gmailToken: { value: string; until: number } | null = null;

/** A short-lived access token from the long-lived refresh token, kept until a minute before it expires. */
async function gmailAccessToken(): Promise<string> {
  if (gmailToken && Date.now() < gmailToken.until) return gmailToken.value;
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: config.GMAIL_REFRESH_TOKEN!,
      client_id: config.GMAIL_CLIENT_ID ?? config.GOOGLE_CLIENT_ID ?? "",
      client_secret: config.GMAIL_CLIENT_SECRET ?? config.GOOGLE_CLIENT_SECRET ?? "",
    }),
    signal: AbortSignal.timeout(10_000),
  });
  const j = (await r.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error?: string; error_description?: string };
  if (!r.ok || !j.access_token) throw new Error(`Google token refresh failed (${r.status}): ${j.error_description ?? j.error ?? "no access token"}`);
  gmailToken = { value: j.access_token, until: Date.now() + Math.max(60, (j.expires_in ?? 3600) - 60) * 1000 };
  return gmailToken.value;
}

/** Gmail API: sends from the Gmail account in MAIL_FROM over HTTPS. */
async function sendGmail(m: Mail): Promise<void> {
  const raw = Buffer.from(mimeMessage(m, config.MAIL_FROM), "utf8").toString("base64url");
  const r = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
    method: "POST",
    headers: { authorization: `Bearer ${await gmailAccessToken()}`, "content-type": "application/json" },
    body: JSON.stringify({ raw }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!r.ok) {
    if (r.status === 401) gmailToken = null;
    throw new Error(`Gmail answered ${r.status}: ${(await r.text().catch(() => "")).slice(0, 200)}`);
  }
}

/** Sends through Brevo or the Gmail API when set up (both HTTPS), otherwise SMTP, otherwise Resend, otherwise the dev outbox. */
export const mailer = {
  async send(m: Mail): Promise<void> {
    // Accounts made by phone sign-in carry a reserved address that must never be mailed.
    if (/\.invalid$/i.test(m.to)) return;
    if (config.BREVO_API_KEY) return sendBrevo(m);
    if (config.GMAIL_REFRESH_TOKEN) return sendGmail(m);
    if (config.SMTP_ENABLED) {
      const transport = nodemailer.createTransport({
        host: config.SMTP_HOST,
        port: config.SMTP_PORT,
        secure: config.SMTP_SECURE,
        auth: { user: config.SMTP_USER, pass: config.SMTP_PASSWORD },
        connectionTimeout: 10_000,
        greetingTimeout: 10_000,
        socketTimeout: 15_000,
      });
      await transport.sendMail({ from: config.MAIL_FROM, to: m.to, subject: m.subject, text: m.text, html: m.html });
      return;
    }
    if (!config.RESEND_API_KEY) {
      outbox.push(m);
      if (outbox.length > 50) outbox.shift();
      logger.info({ to: m.to, subject: m.subject, text: m.text }, "email not sent: RESEND_API_KEY is not set");
      return;
    }
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { authorization: `Bearer ${config.RESEND_API_KEY}`, "content-type": "application/json" },
      body: JSON.stringify({ from: config.MAIL_FROM, to: [m.to], subject: m.subject, text: m.text, html: m.html }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!r.ok) throw new Error(`Email provider answered ${r.status}: ${(await r.text().catch(() => "")).slice(0, 200)}`);
  },
};

const escHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** A plain, branded email with one button. */
export function buttonMail(o: { to: string; subject: string; greeting: string; lines: string[]; button: string; url: string; footer: string }): Mail {
  const text = [o.greeting, "", ...o.lines, "", `${o.button}: ${o.url}`, "", o.footer, "", "VoroniX"].join("\n");
  const html = `<!doctype html><html><body style="margin:0;background:#f4f5fb;font-family:Segoe UI,Helvetica,Arial,sans-serif;color:#141833">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:16px;padding:32px">
<tr><td style="font-size:20px;font-weight:700;padding-bottom:20px"><span style="display:inline-block;width:28px;height:28px;border-radius:8px;background:linear-gradient(135deg,#6d5dfc,#22c3e6);color:#fff;text-align:center;line-height:28px;font-size:16px;margin-right:8px">V</span>VoroniX</td></tr>
<tr><td style="font-size:15px;line-height:1.6"><p style="margin:0 0 12px">${escHtml(o.greeting)}</p>${o.lines.map((l) => `<p style="margin:0 0 12px">${escHtml(l)}</p>`).join("")}</td></tr>
<tr><td style="padding:12px 0 20px"><a href="${escHtml(o.url)}" style="display:inline-block;background:#6d5dfc;color:#ffffff;text-decoration:none;font-weight:600;padding:12px 22px;border-radius:10px">${escHtml(o.button)}</a></td></tr>
<tr><td style="font-size:13px;line-height:1.5;color:#646b85">${escHtml(o.footer)}<br><br>If the button does not work, open this address:<br><span style="word-break:break-all">${escHtml(o.url)}</span></td></tr>
</table></td></tr></table></body></html>`;
  return { to: o.to, subject: o.subject, text, html };
}
