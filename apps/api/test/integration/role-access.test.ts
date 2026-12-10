// Rights on the server for every role: each closed route answers 403 to the
// roles without the right and works for the roles with it, a master cannot
// reach another master's visit by putting its id into the address, other
// businesses see nothing, and sensitive changes land in the audit log with
// the person who made them.
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../../src/app.js";
import { idle } from "../../src/ai/runner.js";
import { hashPassword } from "../../src/auth/password.js";
import { config } from "../../src/config.js";
import { pool } from "../../src/db/pool.js";
import { withTenant } from "../../src/tenancy/context.js";
import { demo, freshDb, signUp } from "./helpers.js";

const app = createApp();
const PASSWORD = "role test pass 1";
const cookieOf = (r: request.Response) =>
  ((r.headers["set-cookie"] as unknown as string[] | undefined) ?? []).map((c) => c.split(";")[0]).find((c) => c.startsWith("vx_session=")) ?? "";

type Who = "owner" | "admin" | "master" | "accountant";
const cookie: Record<Who | "stranger", string> = { owner: "", admin: "", master: "", accountant: "", stranger: "" };
const ids: Record<Who, string> = { owner: "", admin: "", master: "", accountant: "" };
let ownVisit = "";
let foreignVisit = "";
let ownLate = "";
let foreignClient = "";
let spare = ""; // a person whose role the tests change, so no signed-in tester loses the session

const inDemo = <T>(fn: () => Promise<T>) => withTenant(demo, fn);
const visit = (master: string, client: string, start: string, status = "Booked") =>
  inDemo(async () =>
    (
      await pool.query<{ id: string }>(
        `INSERT INTO appointments (client_id, master_id, service_code, start_at, end_at, status, source)
         VALUES ($1, $2, 'HC-01', $3::timestamp, $3::timestamp + interval '60 minutes', $4, 'Admin') RETURNING appointment_id AS id`,
        [client, master, start, status],
      )
    ).rows[0].id,
  );

beforeAll(async () => {
  await freshDb();
  config.AUTH_REQUIRED = true;
  const hash = await hashPassword(PASSWORD);
  for (const [role, masterId] of [["owner", null], ["admin", null], ["master", "MS-01"], ["accountant", null]] as const) {
    const { rows } = await pool.query<{ user_id: string }>(
      `INSERT INTO public.users (business_id, email, full_name, password_hash, role, master_id, email_verified_at)
       VALUES ($1, $2, $3, $4, $5, $6, now()) RETURNING user_id`,
      [demo.id, `${role}@roles.test`, `Test ${role}`, hash, role, masterId],
    );
    ids[role] = rows[0].user_id;
    cookie[role] = cookieOf(await request(app).post("/api/auth/login").send({ email: `${role}@roles.test`, password: PASSWORD }).expect(200));
  }
  spare = (
    await pool.query<{ user_id: string }>(
      `INSERT INTO public.users (business_id, email, full_name, password_hash, role, email_verified_at) VALUES ($1, 'spare@roles.test', 'Spare Person', $2, 'admin', now()) RETURNING user_id`,
      [demo.id, hash],
    )
  ).rows[0].user_id;
  cookie.stranger = cookieOf(
    await signUp(app, { business_name: "Other Shop", full_name: "Other Owner", email: "other@roles.test", password: "other shop pass", timezone: "Asia/Almaty", currency: "KZT" }),
  );
  // Visits long in the past, so they never touch the demo calendar: MS-01 is the test master's card.
  ownVisit = await visit("MS-01", "CL-0005", "2020-01-06 12:00");
  ownLate = await visit("MS-01", "CL-0006", "2020-01-06 14:00");
  foreignVisit = await visit("MS-02", "CL-0007", "2020-01-06 12:00");
  foreignClient = "CL-0007";
});
afterAll(async () => {
  config.AUTH_REQUIRED = false;
  await idle();
  await pool.end();
});

type Case = { method: "get" | "post" | "put" | "patch" | "delete"; path: () => string; body?: object; allow: Who[] };
const SETTINGS = { name: "Barberista", type: "Barbershop", city: "Almaty", prepay_percent: 30, prepay_min_price: 20000 };

/** Closed routes and who may use them. Every other role must get 403. */
const MATRIX: Case[] = [
  { method: "get", path: () => "/api/dashboard/owner", allow: ["owner"] },
  { method: "get", path: () => "/api/dashboard/admin", allow: ["owner", "admin"] },
  { method: "get", path: () => "/api/dashboard/master", allow: ["master"] },
  { method: "get", path: () => "/api/reports/export", allow: ["owner", "accountant"] },
  { method: "get", path: () => "/api/team", allow: ["owner"] },
  { method: "patch", path: () => `/api/team/${spare}`, body: { role: "admin" }, allow: ["owner"] },
  { method: "get", path: () => "/api/settings", allow: ["owner", "admin"] },
  { method: "put", path: () => "/api/settings", body: SETTINGS, allow: ["owner"] },
  { method: "get", path: () => "/api/analytics/no-shows", allow: ["owner", "accountant"] },
  { method: "get", path: () => "/api/analytics/ai", allow: ["owner", "accountant"] },
  { method: "get", path: () => "/api/integrations", allow: ["owner"] },
  { method: "get", path: () => "/api/clients", allow: ["owner", "admin"] },
  { method: "get", path: () => `/api/appointments/free-slots?service_code=HC-01&date=2030-01-07`, allow: ["owner", "admin"] },
  { method: "post", path: () => "/api/clients", body: { display_name: "Matrix Client" }, allow: ["owner", "admin"] },
  { method: "get", path: () => "/api/conversations", allow: ["owner", "admin"] },
  { method: "get", path: () => "/api/conversations/CV-0001", allow: ["owner", "admin"] },
  { method: "get", path: () => "/api/payments", allow: ["owner", "admin", "accountant"] },
  { method: "get", path: () => "/api/knowledge", allow: ["owner", "admin"] },
  { method: "patch", path: () => `/api/appointments/${foreignVisit}/status`, body: { status: "Booked" }, allow: ["owner", "admin"] },
  { method: "put", path: () => "/api/services/ZZ-01", body: { name: "Matrix service", duration_min: 30, price_kzt: 1000 }, allow: ["owner", "admin"] },
];

describe("rights matrix on the server", () => {
  for (const c of MATRIX) {
    for (const who of ["owner", "admin", "master", "accountant"] as Who[]) {
      const allowed = c.allow.includes(who);
      it(`${who} ${allowed ? "may" : "may not"} ${c.method.toUpperCase()} ${c.path().replace(/[0-9a-f-]{36}/, ":id")}`, async () => {
        let r = request(app)[c.method](c.path()).set("Cookie", cookie[who]);
        if (c.body) r = r.send(c.body);
        const res = await r;
        if (allowed) expect(res.status, JSON.stringify(res.body)).toBeLessThan(300);
        else {
          expect(res.status).toBe(403);
          expect(res.body.error).toBe("forbidden");
        }
      });
    }
  }

  it("tells the web app which pages each role may open", async () => {
    const pages = async (who: Who) => (await request(app).get("/api/auth/me").set("Cookie", cookie[who]).expect(200)).body.user;
    expect((await pages("master")).pages).toEqual(["dashboard", "calendar"]);
    expect((await pages("master")).dashboard).toBe("master");
    expect((await pages("admin")).pages).not.toContain("business");
    expect((await pages("admin")).pages).not.toContain("analytics");
    expect((await pages("owner")).dashboard).toBe("owner");
  });
});

describe("a master sees and touches only his own", () => {
  it("gets only his own visits, staff card and no business settings on first load", async () => {
    const b = (await request(app).get("/api/bootstrap").set("Cookie", cookie.master).expect(200)).body;
    expect(b.appointments.length).toBeGreaterThan(0);
    expect(b.appointments.every((a: { master_id: string }) => a.master_id === "MS-01")).toBe(true);
    expect(b.masters.map((m: { id: string }) => m.id)).toEqual(["MS-01"]);
    expect(b.master_services.every((m: { master_id: string }) => m.master_id === "MS-01")).toBe(true);
    expect(b.clients).toEqual([]);
    expect(b.settings).toEqual({ name: "Barberista", type: "Barbershop", city: "Almaty", staff_label: "Master", service_label: "Service" });
    expect(JSON.stringify(b.settings)).not.toContain("prepay");
  });

  it("cannot read another master's visits by filtering for their client", async () => {
    const r = await request(app).get(`/api/appointments?client_id=${foreignClient}`).set("Cookie", cookie.master).expect(200);
    expect(r.body.some((a: { id: string }) => a.id === foreignVisit)).toBe(false);
    const masters = await request(app).get("/api/masters").set("Cookie", cookie.master).expect(200);
    expect(masters.body.map((m: { id: string }) => m.id)).toEqual(["MS-01"]);
  });

  it("gets 403 for another master's visit id on every action, and the visit stays as it was", async () => {
    for (const action of ["arrived", "complete", "no-show"]) {
      const r = await request(app).post(`/api/master/visits/${foreignVisit}/${action}`).set("Cookie", cookie.master).expect(403);
      expect(r.body.error).toBe("forbidden");
    }
    await request(app).post(`/api/master/visits/${foreignVisit}/note`).set("Cookie", cookie.master).send({ text: "not mine" }).expect(403);
    const { rows } = await inDemo(() => pool.query(`SELECT status, arrived_at FROM appointments WHERE appointment_id = $1`, [foreignVisit]));
    expect(rows[0]).toEqual({ status: "Booked", arrived_at: null });
    const notes = await inDemo(() => pool.query(`SELECT notes FROM clients WHERE client_id = $1`, [foreignClient]));
    expect(notes.rows[0].notes).not.toContain("not mine");
  });

  it("gets 404 for a visit that does not exist and 400 for a bad id", async () => {
    await request(app).post("/api/master/visits/AP-999999/complete").set("Cookie", cookie.master).expect(404);
    await request(app).post("/api/master/visits/CL-0001/complete").set("Cookie", cookie.master).expect(400);
  });

  it("closes his own visits and adds a note to his own client", async () => {
    const done = await request(app).post(`/api/master/visits/${ownVisit}/complete`).set("Cookie", cookie.master).expect(200);
    expect(done.body.status).toBe("Completed");
    await request(app).post(`/api/master/visits/${ownVisit}/complete`).set("Cookie", cookie.master).expect(409);
    const gone = await request(app).post(`/api/master/visits/${ownLate}/no-show`).set("Cookie", cookie.master).expect(200);
    expect(gone.body.status).toBe("No-show");
    const note = await request(app).post(`/api/master/visits/${ownVisit}/note`).set("Cookie", cookie.master).send({ text: "Likes a short fade" }).expect(201);
    expect(note.body.notes).toMatch(/Test master: Likes a short fade$/);
  });

  it("a visit of the future cannot be closed yet, and arrival is only for today", async () => {
    const future = await visit("MS-01", "CL-0009", "2031-01-06 12:00");
    await request(app).post(`/api/master/visits/${future}/complete`).set("Cookie", cookie.master).expect(409);
    await request(app).post(`/api/master/visits/${future}/no-show`).set("Cookie", cookie.master).expect(409);
    await request(app).post(`/api/master/visits/${future}/arrived`).set("Cookie", cookie.master).expect(409);
  });

  it("his panel holds only his own day, week and month", async () => {
    const r = (await request(app).get("/api/dashboard/master").set("Cookie", cookie.master).expect(200)).body;
    expect(r.me.id).toBe("MS-01");
    expect(r.currency).toBe("KZT");
    expect(r.today.every((v: { master_id: string }) => v.master_id === "MS-01")).toBe(true);
    expect(r.week).toHaveLength(7);
    expect(r.days_off).toEqual([0]); // the demo MS-01 works Monday to Saturday
    expect(Object.keys(r.month).sort()).toEqual(["clients", "earned", "no_shows", "visits"]);
    expect(JSON.stringify(r)).not.toMatch(/"phone"/);
  });
});

describe("the owner and the administrator panels", () => {
  it("owner panel: money, team, AI and the audit log, counted on the server", async () => {
    const r = (await request(app).get("/api/dashboard/owner").set("Cookie", cookie.owner).expect(200)).body;
    expect(r.timezone).toBe("Asia/Almaty");
    expect(Object.keys(r.kpis)).toEqual(["today", "week", "month"]);
    expect(r.revenue_30d).toHaveLength(30);
    expect(r.revenue_30d.at(-1).day).toBe(r.clock.today);
    const sum = await inDemo(async () =>
      (
        await pool.query(
          `SELECT COALESCE(SUM(s.price_kzt), 0)::int AS v FROM appointments a JOIN services s USING (service_code)
            WHERE a.status = 'Completed' AND a.start_at >= date_trunc('month', localtimestamp) AND a.start_at < localtimestamp`,
        )
      ).rows[0].v,
    );
    expect(r.kpis.month.revenue).toBe(sum);
    expect(r.utilization.length).toBeGreaterThan(0);
    expect(r.utilization.every((u: { pct: number }) => u.pct >= 0 && u.pct <= 100)).toBe(true);
    expect(r.ai).toMatchObject({ handed_to_human: 1 });
    expect(r.top_services.length).toBeLessThanOrEqual(5);
  });

  it("admin panel: schedule with free windows, inbox and tasks, no money of the business", async () => {
    const r = (await request(app).get("/api/dashboard/admin").set("Cookie", cookie.admin).expect(200)).body;
    expect(r).not.toHaveProperty("kpis");
    expect(JSON.stringify(r)).not.toMatch(/revenue|price/);
    for (const col of r.schedule) expect(Array.isArray(col.free)).toBe(true);
    const states = new Set(r.inbox.map((c: { state: string }) => c.state));
    expect([...states].every((s) => s === "human" || s === "ai_answered")).toBe(true);
    expect(r.inbox.find((c: { id: string }) => c.id === "CV-0002")?.state).toBe("human");
    expect(r.inbox.find((c: { id: string }) => c.id === "CV-0003")?.state).toBe("ai_answered");
    expect(Object.keys(r.tasks).sort()).toEqual(["callbacks", "confirm", "late", "no_shows_today", "reminders"]);
  });

  it("the CSV report adds up completed visits only", async () => {
    const r = await request(app).get("/api/reports/export?from=2020-01-01&to=2020-01-31").set("Cookie", cookie.owner).expect(200);
    expect(r.headers["content-type"]).toContain("text/csv");
    const lines = r.text.replace(/^﻿/, "").trim().split("\r\n");
    expect(lines[0]).toBe("Visit,Date,Time,Client,Master,Service,Status,Source,\"Price, KZT\",\"Revenue, KZT\"");
    const completed = lines.filter((l) => l.includes(",Completed,"));
    expect(completed.length).toBeGreaterThan(0); // the visit the master closed above
    const sum = completed.reduce((s, l) => s + Number(l.split(",").at(-1)), 0);
    expect(lines.at(-1)).toBe(`Total,,,,,,,,,${sum}`);
    expect(lines.filter((l) => l.includes(",No-show,")).every((l) => l.endsWith(",0"))).toBe(true);
    await request(app).get("/api/reports/export?from=2020-02-01&to=2020-01-01").set("Cookie", cookie.owner).expect(400);
  });
});

describe("businesses stay apart", () => {
  it("another business's owner sees only their own empty panel and cannot touch these visits", async () => {
    const r = (await request(app).get("/api/dashboard/owner").set("Cookie", cookie.stranger).expect(200)).body;
    expect(r.working_today).toEqual([]);
    expect(r.audit.every((x: { entity: string }) => x.entity === "users" || x.entity === "clients")).toBe(true);
    await request(app).post(`/api/master/visits/${foreignVisit}/complete`).set("Cookie", cookie.stranger).expect(404);
    await request(app).delete(`/api/clients/${foreignClient}`).set("Cookie", cookie.stranger).expect(404);
  });
});

describe("audit log: who, what, when", () => {
  const lastAudit = (table: string, id: string) =>
    inDemo(async () => (await pool.query(`SELECT action, actor, old_row, new_row FROM audit_log WHERE table_name = $1 AND record_id = $2 ORDER BY audit_id DESC LIMIT 1`, [table, id])).rows[0]);

  it("a cancelled visit records the administrator who cancelled it", async () => {
    const id = await visit("MS-03", "CL-0010", "2020-01-08 13:00");
    await request(app).patch(`/api/appointments/${id}/status`).set("Cookie", cookie.admin).send({ status: "Cancelled" }).expect(200);
    const row = await lastAudit("appointments", id);
    expect(row).toMatchObject({ action: "UPDATE", actor: ids.admin });
    expect(row.new_row.status).toBe("Cancelled");
  });

  it("a deleted client records the owner; a client with visits cannot be deleted", async () => {
    const c = await request(app).post("/api/clients").set("Cookie", cookie.owner).send({ display_name: "Short Stay" }).expect(201);
    await request(app).delete(`/api/clients/${c.body.id}`).set("Cookie", cookie.owner).expect(204);
    expect(await lastAudit("clients", c.body.id)).toMatchObject({ action: "DELETE", actor: ids.owner });
    const busy = await request(app).delete("/api/clients/CL-0005").set("Cookie", cookie.owner).expect(409);
    expect(busy.body.error).toBe("client_has_visits");
  });

  it("a role change records the owner and shows up on the owner panel with names", async () => {
    await request(app).patch(`/api/team/${spare}`).set("Cookie", cookie.owner).send({ role: "accountant" }).expect(200);
    const row = await lastAudit("users", spare);
    expect(row).toMatchObject({ action: "UPDATE", actor: ids.owner });
    const panel = (await request(app).get("/api/dashboard/owner").set("Cookie", cookie.owner).expect(200)).body;
    const entry = panel.audit.find((x: { entity: string; record_id: string }) => x.entity === "users" && x.record_id === spare);
    expect(entry).toMatchObject({ action: "role", from: "admin", to: "accountant", name: "Spare Person", actor: { name: "Test owner", role: "owner" } });
  });
});
