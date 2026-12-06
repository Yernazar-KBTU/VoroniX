// Global search in the top bar: one request finds clients, services and
// visits of the current business, with the text passed only as a parameter.
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../../src/app.js";
import { pool } from "../../src/db/pool.js";
import { demo, freshDb } from "./helpers.js";

const app = createApp();

beforeAll(async () => {
  await freshDb();
});
afterAll(async () => {
  await pool.end();
});

describe("global search", () => {
  it("finds a client by name and his visits in one answer", async () => {
    const r = await request(app).get("/api/search").query({ q: "арман т" }).expect(200);
    expect(r.body.clients.map((c: { display_name: string }) => c.display_name)).toContain("Арман Т.");
    expect(r.body.visits.length).toBeGreaterThan(0);
    expect(r.body.visits.every((v: { client: string; master: string }) => /арман/i.test(v.client) || /арман/i.test(v.master))).toBe(true);
  });

  it("finds a service by name or category, with its price", async () => {
    const byName = await request(app).get("/api/search").query({ q: "стрижка" }).expect(200);
    expect(byName.body.services.map((s: { name: string }) => s.name)).toContain("Мужская стрижка");
    expect(byName.body.services[0]).toHaveProperty("price_kzt");
    const byCategory = await request(app).get("/api/search").query({ q: "beard" }).expect(200);
    expect(byCategory.body.services.length).toBeGreaterThan(0);
  });

  it("finds visits by the master's name, newest first", async () => {
    const r = await request(app).get("/api/search").query({ q: "Тимур Б" }).expect(200);
    expect(r.body.visits.length).toBeGreaterThan(0);
    const dates = r.body.visits.map((v: { start_datetime: string }) => v.start_datetime);
    expect([...dates].sort().reverse()).toEqual(dates);
  });

  it("finds a client by phone digits typed in any format", async () => {
    const { rows } = await pool.query(`SELECT phone FROM "${demo.schema}".clients WHERE phone IS NOT NULL ORDER BY client_id LIMIT 1`);
    const digits = String(rows[0].phone).replace(/\D/g, "");
    const r = await request(app).get("/api/search").query({ q: `8 ${digits.slice(1, 4)} ${digits.slice(4)}` }).expect(200);
    expect(r.body.clients.map((c: { phone: string }) => c.phone)).toContain(rows[0].phone);
  });

  it("treats % and _ as plain characters, not as wildcards", async () => {
    const r = await request(app).get("/api/search").query({ q: "%%" }).expect(200);
    expect(r.body).toMatchObject({ clients: [], services: [], visits: [] });
  });

  it("refuses a query shorter than 2 letters", async () => {
    await request(app).get("/api/search").query({ q: "a" }).expect(400);
  });
});
