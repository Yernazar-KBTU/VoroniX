import { describe, expect, it } from "vitest";
import { readSignatureHeaders, signPayload, verifyPaymentSignature } from "../../src/lib/payment-signature.js";

const secret = "test-secret-not-real";
const now = 1_800_000_000;
const ts = String(now);
const body = Buffer.from(JSON.stringify({ event_id: "evt_00000001", type: "payment.succeeded", payment_id: "PM-00001", amount_kzt: 6600 }));

describe("payment webhook signature", () => {
  it("accepts a correct signature", () => {
    const signature = signPayload(secret, ts, body);
    expect(verifyPaymentSignature({ secret, raw: body, timestamp: ts, signature, now })).toBe("ok");
  });

  it("refuses a body that was changed after signing (for example another amount)", () => {
    const signature = signPayload(secret, ts, body);
    const forged = Buffer.from(body.toString().replace("6600", "1"));
    expect(verifyPaymentSignature({ secret, raw: forged, timestamp: ts, signature, now })).toBe("bad_signature");
  });

  it("refuses a signature made with another secret", () => {
    const signature = signPayload("another-secret", ts, body);
    expect(verifyPaymentSignature({ secret, raw: body, timestamp: ts, signature, now })).toBe("bad_signature");
  });

  it("refuses a recorded request that is replayed later", () => {
    const signature = signPayload(secret, ts, body);
    expect(verifyPaymentSignature({ secret, raw: body, timestamp: ts, signature, now: now + 301 })).toBe("stale");
    expect(verifyPaymentSignature({ secret, raw: body, timestamp: ts, signature, now: now + 299 })).toBe("ok");
  });

  it("refuses requests without signature headers or with a garbage signature", () => {
    expect(verifyPaymentSignature({ secret, raw: body, timestamp: undefined, signature: undefined, now })).toBe("missing");
    expect(verifyPaymentSignature({ secret, raw: body, timestamp: ts, signature: "zz", now })).toBe("bad_signature");
    expect(verifyPaymentSignature({ secret, raw: body, timestamp: ts, signature: [], now })).toBe("missing");
  });

  it("during secret rotation the previous secret is still accepted, and an unknown one is not", () => {
    const old = signPayload("old-secret", ts, body);
    expect(verifyPaymentSignature({ secret: ["new-secret", "old-secret"], raw: body, timestamp: ts, signature: old, now })).toBe("ok");
    expect(verifyPaymentSignature({ secret: ["new-secret"], raw: body, timestamp: ts, signature: old, now })).toBe("bad_signature");
  });
});

describe("signature headers of the bank", () => {
  const headers = (h: Record<string, string>) => (name: string) => h[name.toLowerCase()];

  it("reads our own format", () => {
    const got = readSignatureHeaders("voronix", headers({ "x-voronix-timestamp": ts, "x-voronix-signature": "ab12" }));
    expect(got).toEqual({ timestamp: ts, signatures: ["ab12"] });
  });

  it("reads the Stripe-style header with several v1 signatures (secret rotation at the bank)", () => {
    const got = readSignatureHeaders("stripe", headers({ "stripe-signature": `t=${ts},v1=aaaa,v0=ignored,v1=bbbb` }));
    expect(got).toEqual({ timestamp: ts, signatures: ["aaaa", "bbbb"] });
  });

  it("a Stripe-style request verifies end to end", () => {
    const sig = signPayload(secret, ts, body);
    const { timestamp, signatures } = readSignatureHeaders("stripe", headers({ "stripe-signature": `t=${ts},v1=${sig}` }));
    expect(verifyPaymentSignature({ secret, raw: body, timestamp, signature: signatures, now })).toBe("ok");
  });

  it("missing headers give nothing to verify", () => {
    expect(readSignatureHeaders("voronix", headers({}))).toEqual({ timestamp: undefined, signatures: [] });
    expect(readSignatureHeaders("stripe", headers({}))).toEqual({ timestamp: undefined, signatures: [] });
  });
});
