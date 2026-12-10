// Start panels of each role and the master's actions on his own visits.
// Rights come from the matrix in auth/rbac-policy.ts; rows that belong to a
// master's card go through rowAccess(), so a master who puts another
// master's visit id into the address gets 403, not the data.
import { Router, type Request } from "express";
import { z } from "zod";
import { requirePermission } from "../auth/rbac.js";
import { rowAccess, type Permission } from "../auth/rbac-policy.js";
import { pool } from "../db/pool.js";
import { HttpError, conflict, notFound } from "../lib/errors.js";
import { fromMin, toMin } from "../lib/time.js";
import { bus } from "../realtime/bus.js";
import * as dash from "../repositories/dashboard.repo.js";
import * as booking from "../services/booking.service.js";
import { requireTenant } from "../tenancy/context.js";

export const dashboardRouter = Router();

const forbidden = () => new HttpError(403, "Your role is not allowed to do this.", "forbidden");

function place() {
  const t = requireTenant();
  return { timezone: t.timezone, currency: t.currency };
}

/** The master card of the signed-in master; without sign-in (tests) it can be asked with ?master_id=. */
function ownCard(req: Request): string {
  const id = req.user ? req.user.master_id : typeof req.query.master_id === "string" ? req.query.master_id : null;
  if (!id) throw forbidden();
  return id;
}

/**
 * Free windows of at least 30 minutes between visits, from now on, inside the
 * working hours. Times are "HH:MM" of the business clock.
 */
export function freeWindows(workStart: string, workEnd: string, visits: { start: string; end: string }[], nowMin: number, minLen = 30) {
  const out: { from: string; to: string; minutes: number }[] = [];
  const end = toMin(workEnd);
  // From now, rounded up to the next quarter hour.
  let cursor = Math.max(toMin(workStart), Math.ceil(nowMin / 15) * 15);
  const busy = visits.map((v) => [toMin(v.start), v.end < v.start ? 24 * 60 : toMin(v.end)] as const).sort((a, b) => a[0] - b[0]);
  for (const [s, e] of busy) {
    if (s - cursor >= minLen) out.push({ from: fromMin(cursor), to: fromMin(s), minutes: s - cursor });
    cursor = Math.max(cursor, e);
  }
  if (end - cursor >= minLen) out.push({ from: fromMin(cursor), to: fromMin(end), minutes: end - cursor });
  return out;
}

/* ------------------------------------------------------------------ owner */

dashboardRouter.get("/dashboard/owner", requirePermission("dashboard:owner"), async (req, res) => {
  const businessId = req.business?.id ?? requireTenant().id;
  const [clock, kpis, revenue, utilization, topServices, ai, today, rating, audit] = await Promise.all([
    dash.clock(pool),
    dash.ownerKpis(pool),
    dash.revenue30(pool),
    dash.utilization(pool),
    dash.topServices(pool),
    dash.aiWork(pool),
    dash.workingToday(pool),
    dash.masterRating(pool),
    dash.auditLog(pool, businessId),
  ]);
  res.json({ ...place(), clock, kpis, revenue_30d: revenue, utilization, top_services: topServices, ai, working_today: today, rating, audit });
});

const ReportQuery = z.object({
  from: z.string().regex(/^\d{4}-\d\d-\d\d$/).optional(),
  to: z.string().regex(/^\d{4}-\d\d-\d\d$/).optional(),
});

/** A CSV row: quotes where needed, and a leading ' against formulas in spreadsheets. */
const cell = (v: unknown) => {
  let s = String(v ?? "");
  if (/^[=+\-@]/.test(s)) s = `'${s}`;
  return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** Visits of a period with revenue, for Excel. Default: this month so far. */
dashboardRouter.get("/reports/export", requirePermission("revenue:read"), async (req, res) => {
  const q = ReportQuery.parse(req.query);
  const clock = await dash.clock(pool);
  const from = q.from ?? `${clock.today.slice(0, 7)}-01`;
  const to = q.to ?? clock.today;
  if (from > to) throw new HttpError(400, "The start of the period is after its end.", "bad_request");
  const rows = await dash.visitsReport(pool, from, to);
  const head = ["Visit", "Date", "Time", "Client", "Master", "Service", "Status", "Source", `Price, ${place().currency}`, `Revenue, ${place().currency}`];
  const lines = [head, ...rows.map((r) => [r.id, r.date, r.time, r.client, r.master, r.service, r.status, r.source, r.price, r.status === "Completed" ? r.price : 0])];
  const total = rows.filter((r) => r.status === "Completed").reduce((s, r) => s + r.price, 0);
  lines.push(["Total", "", "", "", "", "", "", "", "", total]);
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="voronix-report-${from}-${to}.csv"`);
  res.setHeader("Cache-Control", "no-store");
  // The BOM makes Excel read the file as UTF-8 (Cyrillic names).
  res.send("﻿" + lines.map((l) => l.map(cell).join(",")).join("\r\n") + "\r\n");
});

/* ------------------------------------------------------------------ admin */

dashboardRouter.get("/dashboard/admin", requirePermission("dashboard:admin"), async (_req, res) => {
  const [clock, masters, visits, inbox, tasks] = await Promise.all([dash.clock(pool), dash.workingToday(pool), dash.visitsToday(pool), dash.inbox(pool), dash.adminTasks(pool)]);
  const nowMin = toMin(clock.now.slice(11));
  const schedule = masters.map((m) => {
    const own = visits.filter((v) => v.master_id === m.id);
    return { ...m, visits: own, free: freeWindows(m.work_start, m.work_end, own, nowMin) };
  });
  // Visits of masters who do not work today by their card (booked by hand) still show up.
  const extra = visits.filter((v) => !masters.some((m) => m.id === v.master_id));
  res.json({ ...place(), clock, schedule, other_visits: extra, inbox, tasks });
});

/* ------------------------------------------------------------------ master */

const DOW_ORDER = [1, 2, 3, 4, 5, 6, 0];

dashboardRouter.get("/dashboard/master", requirePermission("dashboard:master"), async (req, res) => {
  const masterId = ownCard(req);
  const [clock, card, today, week, month] = await Promise.all([
    dash.clock(pool),
    dash.masterCard(pool, masterId),
    dash.visitsToday(pool, masterId),
    dash.masterWeek(pool, masterId),
    dash.masterMonth(pool, masterId),
  ]);
  if (!card) throw notFound("Staff card");
  const now = clock.now.slice(11);
  // The client in the chair, or else the next one who has not been seen yet.
  const open = today.filter((v) => v.status === "Booked" || v.status === "Confirmed");
  const next = open.find((v) => v.arrived) ?? open.find((v) => v.end > now) ?? null;
  const nextClient = next ? await dash.masterClient(pool, masterId, next.client_id, `${clock.today} ${next.start}`) : null;
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(`${clock.today}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + i);
    const date = d.toISOString().slice(0, 10);
    const dow = d.getUTCDay();
    const working = card.days.includes(dow);
    return { date, dow, working, work_start: working ? card.work_start : null, work_end: working ? card.work_end : null, visits: week.filter((v) => v.date === date) };
  });
  res.json({
    ...place(),
    clock,
    me: { id: card.id, full_name: card.full_name, specialization: card.specialization, work_start: card.work_start, work_end: card.work_end },
    days_off: DOW_ORDER.filter((d) => !card.days.includes(d)),
    today,
    next: next && nextClient ? { ...next, ...nextClient } : null,
    week: days,
    month,
  });
});

/** A visit as the signed-in person may touch it: 404 when missing, 403 when it is another master's. */
async function visitFor(req: Request, id: string, allRight: Permission, ownRight: Permission) {
  const { rows } = await pool.query<{ id: string; master_id: string; client_id: string; status: string; started: boolean; is_today: boolean; arrived: boolean }>(
    `SELECT appointment_id AS id, master_id, client_id, status, start_at <= localtimestamp AS started,
            start_at >= current_date AND start_at < current_date + 1 AS is_today, arrived_at IS NOT NULL AS arrived
       FROM appointments WHERE appointment_id = $1`,
    [id],
  );
  const a = rows[0];
  if (!a) throw notFound("Appointment");
  if (rowAccess(req.user, a.master_id, allRight, ownRight) === "denied") throw forbidden();
  return a;
}

const VisitId = z.string().regex(/^AP-\d+$/, "not a visit id");
const open = (status: string) => status === "Booked" || status === "Confirmed";

dashboardRouter.post("/master/visits/:id/arrived", requirePermission("appointments:write", "visits:own:status"), async (req, res) => {
  const a = await visitFor(req, VisitId.parse(req.params.id), "appointments:write", "visits:own:status");
  if (!open(a.status)) throw conflict("This visit is already closed.", "visit_closed");
  if (!a.is_today) throw conflict("A client can arrive only on the day of the visit.", "not_today");
  await pool.query(`UPDATE appointments SET arrived_at = COALESCE(arrived_at, now()) WHERE appointment_id = $1`, [a.id]);
  bus.changed("appointments");
  res.json({ id: a.id, arrived: true });
});

dashboardRouter.post("/master/visits/:id/complete", requirePermission("appointments:write", "visits:own:status"), async (req, res) => {
  const a = await visitFor(req, VisitId.parse(req.params.id), "appointments:write", "visits:own:status");
  if (!open(a.status)) throw conflict("This visit is already closed.", "visit_closed");
  if (!a.started) throw conflict("This visit has not started yet.", "visit_not_started");
  res.json(await booking.changeStatus(a.id, "Completed"));
});

dashboardRouter.post("/master/visits/:id/no-show", requirePermission("appointments:write", "visits:own:status"), async (req, res) => {
  const a = await visitFor(req, VisitId.parse(req.params.id), "appointments:write", "visits:own:status");
  if (!open(a.status)) throw conflict("This visit is already closed.", "visit_closed");
  if (a.arrived) throw conflict("The client has arrived, so this is not a no-show.", "client_arrived");
  if (!a.started) throw conflict("This visit has not started yet.", "visit_not_started");
  res.json(await booking.changeStatus(a.id, "No-show"));
});

const NoteBody = z.object({ text: z.string().trim().min(1).max(500) });

/** A note to the client of the visit, added to the client card with the date and the author. */
dashboardRouter.post("/master/visits/:id/note", requirePermission("clients:write", "clients:own:note"), async (req, res) => {
  const a = await visitFor(req, VisitId.parse(req.params.id), "clients:write", "clients:own:note");
  const { text } = NoteBody.parse(req.body);
  const author = req.user?.full_name ?? "Staff";
  const { rows } = await pool.query<{ notes: string }>(
    `WITH line AS (SELECT to_char(current_date, 'YYYY-MM-DD') || ', ' || $2 || ': ' || $3 AS v)
     UPDATE clients SET notes = CASE WHEN btrim(notes) = '' THEN line.v ELSE notes || E'\\n' || line.v END
       FROM line WHERE client_id = $1 RETURNING notes`,
    [a.client_id, author, text.replace(/\s+/g, " ")],
  );
  bus.changed("clients");
  res.status(201).json({ client_id: a.client_id, notes: rows[0]?.notes ?? "" });
});
