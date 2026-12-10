// Admin panel "Team and roles": the owner adds people with a role, changes
// roles and removes access. Nobody else may, and no business sees another's team.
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
let ownerId = "";
let otherOwner = "";
let adminId = "";

beforeAll(async () => {
  await freshDb();
  config.AUTH_REQUIRED = true;
  const a = await signUp(app, { business_name: "North Cut", full_name: "Dana Ross", email: "dana@northcut.test", password: "north cut 2026", timezone: "Asia/Almaty", currency: "KZT" });
  owner = cookieOf(a);
  ownerId = a.body.user.id;
  const b = await signUp(app, { business_name: "South Cut", full_name: "Sam Park", email: "sam@southcut.test", password: "south cut 2026", timezone: "Asia/Almaty", currency: "KZT" });
  otherOwner = cookieOf(b);
});
afterAll(async () => {
  config.AUTH_REQUIRED = false;
  await pool.end();
});

describe("team and roles", () => {
  it("shows the owner the team of their own business only", async () => {
    const r = await request(app).get("/api/team").set("Cookie", owner).expect(200);
    expect(r.body.me).toBe(ownerId);
    expect(r.body.roles).toEqual(["owner", "admin", "accountant", "master"]);
    expect(r.body.members).toHaveLength(1);
    expect(r.body.members[0]).toMatchObject({ email: "dana@northcut.test", role: "owner", status: "active" });
    expect(JSON.stringify(r.body)).not.toContain("password");
  });

  it("adds a person with a role and emails a link to set their own password", async () => {
    const r = await request(app).post("/api/team").set("Cookie", owner).send({ email: "Alex@NorthCut.test", full_name: "Alex Kim", role: "admin" }).expect(201);
    expect(r.body).toMatchObject({ email: "alex@northcut.test", role: "admin", status: "invited" });
    adminId = r.body.id;
    expect(inviteToken("alex@northcut.test")).not.toBe("");
    await request(app).post("/api/auth/login").send({ email: "alex@northcut.test", password: "anything at all" }).expect(401);
  });

  it("refuses an email that already has an account", async () => {
    const r = await request(app).post("/api/team").set("Cookie", owner).send({ email: "sam@southcut.test", full_name: "Sam", role: "admin" }).expect(409);
    expect(r.body.error).toBe("email_taken");
  });

  it("lets the invited person set a password, sign in and work with the admin rights only", async () => {
    const set = await request(app).post("/api/auth/reset").send({ token: inviteToken("alex@northcut.test"), password: "alex own pass 1" }).expect(200);
    const admin = cookieOf(set);
    await request(app).get("/api/clients").set("Cookie", admin).expect(200);
    await request(app).get("/api/integrations").set("Cookie", admin).expect(403);
    // The administrator keeps the price list and staff up to date, but business setup is the owner's.
    await request(app).put("/api/services/NC-01").set("Cookie", admin).send({ name: "Fade cut", duration_min: 45, price_kzt: 6000 }).expect(201);
    await request(app).put("/api/settings").set("Cookie", admin).send({ name: "Taken over" }).expect(403);
    const denied = await request(app).get("/api/team").set("Cookie", admin).expect(403);
    expect(denied.body.error).toBe("forbidden");
    await request(app).post("/api/team").set("Cookie", admin).send({ email: "x@northcut.test", full_name: "X", role: "owner" }).expect(403);
    const team = await request(app).get("/api/team").set("Cookie", owner).expect(200);
    expect(team.body.members.find((m: { id: string }) => m.id === adminId).status).toBe("active");
  });

  it("keeps several accounts signed in in one browser; each tab picks one, sign-out drops only that one", async () => {
    // The owner's browser signs in as the administrator too: both stay signed in.
    const both = cookieOf(await request(app).post("/api/auth/login").set("Cookie", owner).send({ email: "alex@northcut.test", password: "alex own pass 1" }).expect(200));
    const me = await request(app).get("/api/auth/me").set("Cookie", both).expect(200);
    expect(me.body.user.email).toBe("alex@northcut.test"); // the newest account answers by default
    expect(me.body.accounts.map((a: { email: string }) => a.email)).toEqual(["alex@northcut.test", "dana@northcut.test"]);
    // A tab that works as the owner keeps the owner's rights.
    const asOwner = (r: request.Test) => r.set("Cookie", both).set("X-VX-Account", ownerId);
    expect((await asOwner(request(app).get("/api/auth/me")).expect(200)).body.user.role).toBe("owner");
    await asOwner(request(app).get("/api/team")).expect(200);
    await request(app).get("/api/team").set("Cookie", both).expect(403);
    await request(app).get(`/api/team?as=${ownerId}`).set("Cookie", both).expect(200);
    // Signing the administrator out leaves the owner signed in.
    const out = await request(app).post("/api/auth/logout").set("Cookie", both).expect(204);
    const left = cookieOf(out);
    const after = await request(app).get("/api/auth/me").set("Cookie", left).expect(200);
    expect(after.body.user.role).toBe("owner");
    expect(after.body.accounts).toHaveLength(1);
  });

  it("lets the owner set an invitee's password in their own browser without losing the owner's session", async () => {
    const kai = await request(app).post("/api/team").set("Cookie", owner).send({ email: "kai@northcut.test", full_name: "Kai", role: "accountant" }).expect(201);
    const set = await request(app).post("/api/auth/reset").set("Cookie", owner).send({ token: inviteToken("kai@northcut.test"), password: "kai own pass 1", sign_in: false }).expect(200);
    expect(set.body).toMatchObject({ email: "kai@northcut.test", signed_in: false });
    expect(set.headers["set-cookie"]).toBeUndefined();
    // The owner is still the owner in this browser, and the invitee can sign in elsewhere.
    await request(app).get("/api/team").set("Cookie", owner).expect(200);
    await request(app).post("/api/auth/login").send({ email: "kai@northcut.test", password: "kai own pass 1" }).expect(200);
    await request(app).delete(`/api/team/${kai.body.id}`).set("Cookie", owner).expect(204);
  });

  it("asks for a staff card when the role is master", async () => {
    const r = await request(app).patch(`/api/team/${adminId}`).set("Cookie", owner).send({ role: "master" }).expect(400);
    expect(r.body.error).toBe("master_required");
    const bad = await request(app).patch(`/api/team/${adminId}`).set("Cookie", owner).send({ role: "master", master_id: "MS-99" }).expect(400);
    expect(bad.body.error).toBe("master_not_found");
  });

  it("changes a role without signing the person out, the new rights apply at once, and writes it to the audit log", async () => {
    const login = await request(app).post("/api/auth/login").send({ email: "alex@northcut.test", password: "alex own pass 1" }).expect(200);
    const again = cookieOf(login);
    await request(app).get("/api/clients").set("Cookie", again).expect(200); // still an administrator
    const r = await request(app).patch(`/api/team/${adminId}`).set("Cookie", owner).send({ role: "accountant" }).expect(200);
    expect(r.body.role).toBe("accountant");
    await request(app).get("/api/payments").set("Cookie", again).expect(200); // the same session, now with the accountant's rights
    await request(app).get("/api/clients").set("Cookie", again).expect(403);
    expect((await request(app).get("/api/auth/me").set("Cookie", again).expect(200)).body.user.role).toBe("accountant");
    await request(app).get("/api/integrations").set("Cookie", again).expect(403);
    // An accountant cannot change prices or staff, and the search shows no client cards.
    await request(app).put("/api/services/NC-01").set("Cookie", again).send({ name: "Free cut", duration_min: 45, price_kzt: 1 }).expect(403);
    await request(app).post("/api/masters").set("Cookie", again).send({ full_name: "Ghost", work_start: "10:00", work_end: "18:00", days: [1] }).expect(403);
    const found = await request(app).get("/api/search").set("Cookie", again).query({ q: "fade" }).expect(200);
    expect(found.body.clients).toEqual([]);
    // The first-load bundle follows the same rules: no client cards, chats or visits for an accountant.
    const boot = await request(app).get("/api/bootstrap").set("Cookie", again).expect(200);
    expect(boot.body).toMatchObject({ clients: [], client_channels: [], conversations: [], appointments: [], knowledge: [] });
    await request(app).get("/api/conversations").set("Cookie", again).expect(403);
    await request(app).post("/api/ai/ask").set("Cookie", again).send({ question: "prices?" }).expect(403);
    expect(found.body.services.map((x: { name: string }) => x.name)).toEqual(["Fade cut"]);
    const { rows } = await pool.query(`SELECT action, old_row, new_row FROM ${await schemaOf("North Cut")}.audit_log WHERE table_name = 'users' AND record_id = $1 ORDER BY audit_id`, [adminId]);
    expect(rows.map((x) => x.action)).toEqual(["INSERT", "UPDATE"]);
    expect(rows[1].old_row.role).toBe("admin");
    expect(rows[1].new_row).toMatchObject({ role: "accountant", changed_by: ownerId });
  });

  it("does not let the owner change their own role or remove themselves", async () => {
    expect((await request(app).patch(`/api/team/${ownerId}`).set("Cookie", owner).send({ role: "admin" }).expect(400)).body.error).toBe("own_role");
    expect((await request(app).delete(`/api/team/${ownerId}`).set("Cookie", owner).expect(400)).body.error).toBe("own_account");
  });

  it("keeps businesses apart: another owner cannot see or touch this team", async () => {
    const r = await request(app).get("/api/team").set("Cookie", otherOwner).expect(200);
    expect(r.body.members.map((m: { email: string }) => m.email)).toEqual(["sam@southcut.test"]);
    await request(app).patch(`/api/team/${adminId}`).set("Cookie", otherOwner).send({ role: "owner" }).expect(404);
    await request(app).delete(`/api/team/${adminId}`).set("Cookie", otherOwner).expect(404);
  });

  it("removes access: the person can no longer sign in", async () => {
    await request(app).delete(`/api/team/${adminId}`).set("Cookie", owner).expect(204);
    await request(app).post("/api/auth/login").send({ email: "alex@northcut.test", password: "alex own pass 1" }).expect(401);
    const team = await request(app).get("/api/team").set("Cookie", owner).expect(200);
    expect(team.body.members).toHaveLength(1);
  });
});

async function schemaOf(name: string): Promise<string> {
  const { rows } = await pool.query<{ schema_name: string }>(`SELECT business_schema AS schema_name FROM public.businesses WHERE name = $1`, [name]);
  return `"${rows[0].schema_name}"`;
}
