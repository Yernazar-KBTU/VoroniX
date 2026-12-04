 // plays the BANK for the payment webhook, so the CRM side can be
// tested without a real bank.
import { createHmac, randomUUID } from "node:crypto";

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, cur, i, all) => (cur.startsWith("--") ? [...acc, [cur.slice(2), all[i + 1]]] : acc), []),
);
const url = args.url ?? "http://localhost:3000";
const secret = args.secret ?? process.env.PAYMENT_WEBHOOK_SECRET;
const scheme = args.scheme ?? "voronix";
const { business, payment } = args;
const amount = Number(args.amount);
if (!business || !payment || !Number.isInteger(amount) || amount <= 0 || !secret) {
  console.error("Need --business, --payment, --amount and the secret (--secret or PAYMENT_WEBHOOK_SECRET).");
  process.exit(2);
}
const endpoint = `${url}/api/channels/${business}/payments/webhook`;

const sign = (key, ts, body) => createHmac("sha256", key).update(`${ts}.`).update(body).digest("hex");
const nowSec = () => Math.floor(Date.now() / 1000);
const eventId = () => `evt_${randomUUID().slice(0, 12)}`;
const event = (over = {}) => ({ event_id: eventId(), type: "payment.succeeded", payment_id: payment, amount_kzt: amount, ...over });

/** What the bank does: serialise, sign the exact bytes, send. `tamper` changes the body AFTER signing. */
async function send(obj, { key = secret, ts = nowSec(), tamper, unsigned } = {}) {
  const body = JSON.stringify(obj);
  const headers = { "content-type": "application/json" };
  if (!unsigned) {
    const sig = sign(key, String(ts), body);
    if (scheme === "stripe") headers["stripe-signature"] = `t=${ts},v1=${sig}`;
    else {
      headers["x-voronix-timestamp"] = String(ts);
      headers["x-voronix-signature"] = sig;
    }
  }
  const res = await fetch(endpoint, { method: "POST", headers, body: tamper ? tamper(body) : body });
  const text = await res.text();
  let json = {};
  try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, json };
}

const repeated = event(); // the same event is sent twice later
const scenarios = [
  ["no signature at all", () => send(event(), { unsigned: true }), 401],
  ["signed with a wrong secret", () => send(event(), { key: "not-the-secret" }), 401],
  ["body changed after signing (amount 1)", () => send(event(), { tamper: (b) => b.replace(String(amount), "1") }), 401],
  ["old request replayed (10 minutes old, signature is valid)", () => send(event(), { ts: nowSec() - 600 }), 401],
  ["valid signature, but the amount is not the payment's amount", () => send(event({ amount_kzt: amount + 1 })), 422],
  ["valid signature, payment does not exist", () => send(event({ payment_id: "PM-99999" })), 404],
  ["other event type is ignored", () => send(event({ type: "payment.created" })), 200, "ignored"],
  ["payment succeeded (the real one)", () => send(repeated), 200, "processed"],
  ["the SAME event sent again (bank retry)", () => send(repeated), 200, "duplicate"],
  ["a NEW event for an already paid payment (no double payment)", () => send(event()), 200, "processed"],
];
if (args["previous-secret"]) {
  scenarios.push(["signed with the previous secret (rotation window)", () => send(event(), { key: args["previous-secret"] }), 200, "processed"]);
}

let failed = 0;
console.log(`Bank simulator -> ${endpoint}  (scheme: ${scheme})\n`);
for (const [name, run, wantStatus, wantBody] of scenarios) {
  let got;
  try {
    got = await run();
  } catch (err) {
    got = { status: 0, json: { message: String(err.message ?? err) } };
  }
  const ok = got.status === wantStatus && (wantBody === undefined || got.json.status === wantBody);
  if (!ok) failed++;
  const want = wantBody ? `${wantStatus} ${wantBody}` : String(wantStatus);
  const had = got.json.status ? `${got.status} ${got.json.status}` : String(got.status);
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}\n      expected ${want}, got ${had}${ok ? "" : "  " + JSON.stringify(got.json)}`);
}
console.log(`\n${scenarios.length - failed}/${scenarios.length} passed`);
process.exit(failed ? 1 : 0);
