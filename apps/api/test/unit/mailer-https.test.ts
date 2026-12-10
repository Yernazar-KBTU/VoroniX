// Email over HTTPS (Brevo, Gmail API): the ways that work where SMTP ports are blocked (Render free plan).
import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.resetModules();
});

async function loadMailer(env: Record<string, string>) {
  for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
  vi.resetModules();
  return import("../../src/lib/mailer.js");
}

const letter = { to: "anna@example.com", subject: "Hi", text: "plain", html: "<p>html</p>" };

describe("mailer: Brevo HTTP API", () => {
  it("reads the sender name and address from MAIL_FROM", async () => {
    const { parseFrom } = await loadMailer({});
    expect(parseFrom("VoroniX <hello@voronix.kz>")).toEqual({ name: "VoroniX", email: "hello@voronix.kz" });
    expect(parseFrom('"Barberista" <a@b.kz>')).toEqual({ name: "Barberista", email: "a@b.kz" });
    expect(parseFrom("solo@b.kz")).toEqual({ name: "VoroniX", email: "solo@b.kz" });
  });

  it("sends through Brevo first when its key is set, even with SMTP configured", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ messageId: "x" }), { status: 201 }));
    vi.stubGlobal("fetch", fetchMock);
    const { mailer } = await loadMailer({ BREVO_API_KEY: "test-key", MAIL_FROM: "VoroniX <hello@voronix.kz>", SMTP_HOST: "smtp.gmail.com", SMTP_USER: "u", SMTP_PASSWORD: "p" });
    await mailer.send(letter);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.brevo.com/v3/smtp/email");
    expect((init.headers as Record<string, string>)["api-key"]).toBe("test-key");
    const body = JSON.parse(String(init.body));
    expect(body).toMatchObject({ sender: { name: "VoroniX", email: "hello@voronix.kz" }, to: [{ email: "anna@example.com" }], subject: "Hi", htmlContent: "<p>html</p>", textContent: "plain" });
  });

  it("reports Brevo's refusal instead of pretending the email went out", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response('{"message":"sender not valid"}', { status: 400 })));
    const { mailer } = await loadMailer({ BREVO_API_KEY: "test-key" });
    await expect(mailer.send(letter)).rejects.toThrow(/Brevo answered 400/);
  });
});

describe("mailer: Gmail API", () => {
  it("builds a UTF-8 MIME letter with text and HTML", async () => {
    const { mimeMessage } = await loadMailer({});
    const raw = mimeMessage({ to: "a@b.kz", subject: "Приглашение в VoroniX", text: "Здравствуйте", html: "<p>Привет</p>" }, "VoroniX <me@gmail.com>");
    expect(raw).toMatch(/^From: VoroniX <me@gmail\.com>\r\n/);
    expect(raw).toContain("To: a@b.kz");
    expect(raw).toContain(`Subject: =?UTF-8?B?${Buffer.from("Приглашение в VoroniX").toString("base64")}?=`);
    expect(raw).toContain("multipart/alternative");
    expect(raw).toContain(Buffer.from("Здравствуйте").toString("base64"));
  });

  it("refreshes an access token once and sends the raw letter", async () => {
    const fetchMock = vi.fn(async (url: string) =>
      url.includes("oauth2")
        ? new Response(JSON.stringify({ access_token: "at-1", expires_in: 3600 }), { status: 200 })
        : new Response(JSON.stringify({ id: "m1" }), { status: 200 }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const { mailer } = await loadMailer({ GMAIL_REFRESH_TOKEN: "rt", GOOGLE_CLIENT_ID: "cid", GOOGLE_CLIENT_SECRET: "cs", MAIL_FROM: "VoroniX <me@gmail.com>" });
    await mailer.send(letter);
    await mailer.send(letter);
    const urls = fetchMock.mock.calls.map((c) => String(c[0]));
    expect(urls.filter((u) => u.includes("oauth2")).length).toBe(1);
    expect(urls.filter((u) => u.includes("gmail.googleapis.com")).length).toBe(2);
    const tokenBody = String((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body);
    expect(tokenBody).toContain("refresh_token=rt");
    expect(tokenBody).toContain("client_id=cid");
    const send = fetchMock.mock.calls[1] as unknown as [string, RequestInit];
    expect((send[1].headers as Record<string, string>).authorization).toBe("Bearer at-1");
    const raw = Buffer.from(JSON.parse(String(send[1].body)).raw, "base64url").toString("utf8");
    expect(raw).toContain("To: anna@example.com");
  });

  it("explains a refused token instead of pretending the email went out", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "invalid_grant", error_description: "Token has been expired or revoked." }), { status: 400 })));
    const { mailer } = await loadMailer({ GMAIL_REFRESH_TOKEN: "old" });
    await expect(mailer.send(letter)).rejects.toThrow(/Token has been expired or revoked/);
  });
});
