import { createHmac, timingSafeEqual } from "node:crypto";

export type SignatureVerdict = "ok" | "missing" | "stale" | "bad_signature";

/**
 * How the bank puts the signature into the request:
 *   voronix  x-voronix-timestamp + x-voronix-signature (our own simple format, used by the simulator)
 *   stripe   one header "stripe-signature: t=<unix seconds>,v1=<hex>[,v1=<hex>]" (the format Stripe documents)
 * Both sign the same thing: HMAC-SHA256 over "<timestamp>.<raw body>". A real bank with another
 * format gets its own branch in readSignatureHeaders; the checking below does not change.
 */
export type SignatureScheme = "voronix" | "stripe";

/** How far the timestamp may be from our clock. A recorded request older than this is refused. */
export const TOLERANCE_SECONDS = 300;

/** HMAC-SHA256 over "<timestamp>.<raw body>", as hex. The bank signs the same way. */
export function signPayload(secret: string, timestamp: string, raw: Buffer | string): string {
  return createHmac("sha256", secret).update(`${timestamp}.`).update(raw).digest("hex");
}

/** Takes the timestamp and the signature(s) out of the headers of the chosen scheme. */
export function readSignatureHeaders(
  scheme: SignatureScheme,
  header: (name: string) => string | undefined,
): { timestamp: string | undefined; signatures: string[] } {
  if (scheme === "stripe") {
    const value = header("stripe-signature");
    let timestamp: string | undefined;
    const signatures: string[] = [];
    for (const part of (value ?? "").split(",")) {
      const eq = part.indexOf("=");
      if (eq < 0) continue;
      const key = part.slice(0, eq).trim();
      const val = part.slice(eq + 1).trim();
      if (key === "t") timestamp = val;
      else if (key === "v1") signatures.push(val); // several v1 values appear while a secret is rotated
    }
    return { timestamp, signatures };
  }
  const signature = header("x-voronix-signature");
  return { timestamp: header("x-voronix-timestamp"), signatures: signature ? [signature] : [] };
}

/**
 * Accepts the request if ANY of our secrets (the current one and, during rotation, the previous one)
 * produces ANY of the signatures sent. The comparison is constant-time.
 */
export function verifyPaymentSignature(input: {
  secret: string | string[];
  raw: Buffer | undefined; // the exact bytes that arrived, not re-serialised JSON
  timestamp: string | undefined;
  signature: string | string[] | undefined;
  now?: number; // unix seconds, for tests
  toleranceSeconds?: number;
}): SignatureVerdict {
  const { raw, timestamp } = input;
  const secrets = (Array.isArray(input.secret) ? input.secret : [input.secret]).filter(Boolean);
  const signatures = Array.isArray(input.signature) ? input.signature : input.signature ? [input.signature] : [];
  if (!raw || !timestamp || !signatures.length || !secrets.length) return "missing";
  if (!/^\d{10}$/.test(timestamp)) return "bad_signature";

  let matched = false;
  for (const secret of secrets) {
    const expected = Buffer.from(signPayload(secret, timestamp, raw), "hex");
    for (const sig of signatures) {
      const given = Buffer.from(sig, "hex");
      if (given.length === expected.length && timingSafeEqual(expected, given)) matched = true;
    }
  }
  if (!matched) return "bad_signature";

  const now = input.now ?? Math.floor(Date.now() / 1000);
  if (Math.abs(now - Number(timestamp)) > (input.toleranceSeconds ?? TOLERANCE_SECONDS)) return "stale";
  return "ok";
}
