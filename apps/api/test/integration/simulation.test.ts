// Live demo simulation: virtual clients write through the chats like people, the
// offline AI books them, and "clear" removes only what the virtual clients left.
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../../src/app.js";
import { idle } from "../../src/ai/runner.js";
import { pool } from "../../src/db/pool.js";
import { freshDb, until } from "./helpers.js";

const api = request(createApp());
type Status = { running: boolean; total: number; arrived: number; booked: number; handoff: number; failed: number; messages: number } | null;

beforeAll(freshDb);
afterAll(async () => {
  await idle();
  await pool.end();
});

describe("live demo: virtual clients", () => {
  it("has no run before the first start", async () => {
    expect((await api.get("/api/demo/simulation").expect(200)).body).toBeNull();
  });

  it("books virtual clients through the chats with the business's AI", async () => {
    const before = Number((await pool.query(`SELECT count(*) FROM appointments`)).rows[0].count);
    const start = await api.post("/api/demo/simulation").send({ clients: 6, spread_seconds: 0 }).expect(202);
    expect(start.body.running).toBe(true);
    expect(start.body.total).toBe(6);
    const done: Status = await until(async () => (await api.get("/api/demo/simulation")).body as Status, (s) => !!s && !s.running, 90_000);
    expect(done!.arrived).toBe(6);
    expect(done!.booked + done!.handoff + done!.failed).toBe(6);
    expect(done!.booked).toBeGreaterThanOrEqual(5);
    const after = Number((await pool.query(`SELECT count(*) FROM appointments`)).rows[0].count);
    expect(after - before).toBe(done!.booked);
    const chats = await pool.query(`SELECT messenger FROM conversations WHERE external_user_id LIKE 'sim\\_%'`);
    expect(chats.rowCount).toBe(6);
  }, 120_000);

  it("refuses bad input", async () => {
    await api.post("/api/demo/simulation").send({ clients: 500 }).expect(400);
  });

  it("clears only the virtual clients", async () => {
    const realClients = Number((await pool.query(`SELECT count(*) FROM clients WHERE client_id NOT IN (SELECT client_id FROM client_channels WHERE external_user_id LIKE 'sim\\_%')`)).rows[0].count);
    const out = (await api.delete("/api/demo/simulation").expect(200)).body;
    expect(out.conversations).toBe(6);
    expect(Number((await pool.query(`SELECT count(*) FROM conversations WHERE external_user_id LIKE 'sim\\_%'`)).rows[0].count)).toBe(0);
    expect(Number((await pool.query(`SELECT count(*) FROM client_channels WHERE external_user_id LIKE 'sim\\_%'`)).rows[0].count)).toBe(0);
    expect(Number((await pool.query(`SELECT count(*) FROM clients`)).rows[0].count)).toBe(realClients);
    expect((await api.get("/api/demo/simulation").expect(200)).body).toBeNull();
  });
});
