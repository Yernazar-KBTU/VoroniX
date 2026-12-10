// Brevo's HTTP API is the way to send email where SMTP ports are blocked (Render's free plan).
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
