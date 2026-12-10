// "Delete my account": an employee removes only their own sign-in; the last
// owner removes the whole business. Both confirm by typing their email.
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../../src/app.js";
import { config } from "../../src/config.js";
import { pool } from "../../src/db/pool.js";
import { outbox } from "../../src/lib/mailer.js";
import { freshDb, signUp } from "./helpers.js";

const app = createApp();
const cookieOf = (r: request.Response) =>
  ((r.headers["set-cookie"] as unknown as string[] | undefined) ?? []).map((c) => c.split(";")[0]).find((c) => c.startsWith("vx_session=")) ?? "";
const inviteToken = (email: string) => {
  const mail = [...outbox].reverse().find((m) => m.to === email && m.subject.startsWith("You are invited"));
  return /#reset=([\w-]+)/.exec(mail?.text ?? "")?.[1] ?? "";
};

let owner = "";
let businessId = "";
let other = "";

beforeAll(async () => {
  await freshDb();
  config.AUTH_REQUIRED = true;
  const a = await signUp(app, { business_name: "East Cut", full_name: "Lee Park", email: "lee@eastcut.test", password: "east cut 2026", timezone: "Asia/Almaty", currency: "KZT" });
  owner = cookieOf(a);
  businessId = a.body.business.id;
  other = cookieOf(await signUp(app, { business_name: "West Cut", full_name: "Max Ito", email: "max@westcut.test", password: "west cut 2026", timezone: "Asia/Almaty", currency: "KZT" }));
});
afterAll(async () => {
  config.AUTH_REQUIRED = false;
  await pool.end();
});

describe("delete my account", () => {
  it("lets an employee delete only their own account", async () => {
    await request(app).post("/api/team").set("Cookie", owner).send({ email: "ann@eastcut.test", full_name: "Ann", role: "admin" }).expect(201);
    const ann = cookieOf(await request(app).post("/api/auth/reset").send({ token: inviteToken("ann@eastcut.test"), password: "ann own pass 1" }).expect(200));
    expect((await request(app).get("/api/auth/account/deletion").set("Cookie", ann).expect(200)).body).toMatchObject({ scope: "user", email: "ann@eastcut.test" });
    const wrong = await request(app).delete("/api/auth/account").set("Cookie", ann).send({ confirm_email: "someone@else.test" }).expect(400);
    expect(wrong.body.error).toBe("confirm_mismatch");
    expect((await request(app).delete("/api/auth/account").set("Cookie", ann).send({ confirm_email: "ANN@eastcut.test" }).expect(200)).body).toEqual({ deleted: "user" });
    await request(app).get("/api/auth/me").set("Cookie", ann).expect(401);
    await request(app).post("/api/auth/login").send({ email: "ann@eastcut.test", password: "ann own pass 1" }).expect(401);
    // The business and its owner are untouched.
    const team = await request(app).get("/api/team").set("Cookie", owner).expect(200);
    expect(team.body.members.map((m: { email: string }) => m.email)).toEqual(["lee@eastcut.test"]);
  });

  it("deletes the whole business when its last owner deletes the account", async () => {
    expect((await request(app).get("/api/auth/account/deletion").set("Cookie", owner).expect(200)).body.scope).toBe("business");
    await request(app).post("/api/clients").set("Cookie", owner).send({ display_name: "Some Client", phone: "+77010000001" });
    const r = await request(app).delete("/api/auth/account").set("Cookie", owner).send({ confirm_email: "lee@eastcut.test" }).expect(200);
    expect(r.body).toEqual({ deleted: "business" });
    await request(app).get("/api/auth/me").set("Cookie", owner).expect(401);
    expect((await pool.query(`SELECT 1 FROM public.businesses WHERE business_id = $1`, [businessId])).rowCount).toBe(0);
    expect((await pool.query(`SELECT 1 FROM information_schema.schemata WHERE schema_name = $1`, [`t_${businessId.replace(/-/g, "")}`])).rowCount).toBe(0);
    // Another business keeps working.
    await request(app).get("/api/clients").set("Cookie", other).expect(200);
  });

  it("refuses without a sign-in", async () => {
    await request(app).delete("/api/auth/account").send({ confirm_email: "x@y.test" }).expect(401);
  });
});
