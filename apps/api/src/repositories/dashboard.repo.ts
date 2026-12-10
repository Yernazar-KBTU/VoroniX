// Numbers for the start panels of each role. Everything is counted here, in
// SQL, on the business's own clock: the pool sets the connection time zone to
// the business's zone, so current_date and localtimestamp are its wall clock,
// and visit times (TIMESTAMP) are wall-clock times too. Revenue is the price of
// completed visits; cancelled visits and no-shows never count as money.
import type { Db } from "../db/pool.js";

const n = (v: unknown) => Number(v ?? 0);

/* ------------------------------------------------------------------ owner */

export interface PeriodKpi {
  revenue: number;
  prev_revenue: number;
  bookings: number;
  prev_bookings: number;
  new_clients: number;
  prev_new_clients: number;
  completed: number;
  prev_completed: number;
  no_shows: number;
  prev_no_shows: number;
}

/**
 * Today, this week and this month so far, each against the same stretch of
 * the period before (Monday to now against last Monday to the same hour).
 * Bookings are visits booked in the period (by creation time).
 */
export async function ownerKpis(db: Db): Promise<Record<"today" | "week" | "month", PeriodKpi>> {
  const { rows } = await db.query(
    `WITH p(k, s, e, ps, pe) AS (VALUES
       ('today', current_date::timestamp, localtimestamp, current_date::timestamp - interval '1 day', localtimestamp - interval '1 day'),
       ('week', date_trunc('week', localtimestamp), localtimestamp, date_trunc('week', localtimestamp) - interval '7 days', localtimestamp - interval '7 days'),
       ('month', date_trunc('month', localtimestamp), localtimestamp, date_trunc('month', localtimestamp) - interval '1 month',
         LEAST(date_trunc('month', localtimestamp), date_trunc('month', localtimestamp) - interval '1 month' + (localtimestamp - date_trunc('month', localtimestamp))))
     )
     SELECT p.k,
       (SELECT COALESCE(SUM(s.price_kzt), 0) FROM appointments a JOIN services s ON s.service_code = a.service_code
         WHERE a.status = 'Completed' AND a.start_at >= p.s AND a.start_at < p.e) AS revenue,
       (SELECT COALESCE(SUM(s.price_kzt), 0) FROM appointments a JOIN services s ON s.service_code = a.service_code
         WHERE a.status = 'Completed' AND a.start_at >= p.ps AND a.start_at < p.pe) AS prev_revenue,
       (SELECT COUNT(*) FROM appointments a WHERE a.created_at >= p.s AND a.created_at < p.e) AS bookings,
       (SELECT COUNT(*) FROM appointments a WHERE a.created_at >= p.ps AND a.created_at < p.pe) AS prev_bookings,
       (SELECT COUNT(*) FROM clients c WHERE c.created_at >= p.s AND c.created_at < p.e) AS new_clients,
       (SELECT COUNT(*) FROM clients c WHERE c.created_at >= p.ps AND c.created_at < p.pe) AS prev_new_clients,
       (SELECT COUNT(*) FROM appointments a WHERE a.status = 'Completed' AND a.start_at >= p.s AND a.start_at < p.e) AS completed,
       (SELECT COUNT(*) FROM appointments a WHERE a.status = 'Completed' AND a.start_at >= p.ps AND a.start_at < p.pe) AS prev_completed,
       (SELECT COUNT(*) FROM appointments a WHERE a.status = 'No-show' AND a.start_at >= p.s AND a.start_at < p.e) AS no_shows,
       (SELECT COUNT(*) FROM appointments a WHERE a.status = 'No-show' AND a.start_at >= p.ps AND a.start_at < p.pe) AS prev_no_shows
     FROM p`,
  );
  const out = {} as Record<"today" | "week" | "month", PeriodKpi>;
  for (const r of rows) {
    out[r.k as "today"] = {
      revenue: n(r.revenue), prev_revenue: n(r.prev_revenue),
      bookings: n(r.bookings), prev_bookings: n(r.prev_bookings),
      new_clients: n(r.new_clients), prev_new_clients: n(r.prev_new_clients),
      completed: n(r.completed), prev_completed: n(r.prev_completed),
      no_shows: n(r.no_shows), prev_no_shows: n(r.prev_no_shows),
    };
  }
  return out;
}

/** Revenue of each of the last 30 days, today included, with no gaps. */
export async function revenue30(db: Db): Promise<{ day: string; revenue: number; visits: number }[]> {
  const { rows } = await db.query(
    `SELECT to_char(d, 'YYYY-MM-DD') AS day, COALESCE(SUM(s.price_kzt), 0) AS revenue, COUNT(a.appointment_id) AS visits
       FROM generate_series((current_date - 29)::timestamp, current_date::timestamp, interval '1 day') d
       LEFT JOIN appointments a ON a.status = 'Completed' AND a.start_at >= d AND a.start_at < d + interval '1 day'
       LEFT JOIN services s ON s.service_code = a.service_code
      GROUP BY d ORDER BY d`,
  );
  return rows.map((r) => ({ day: r.day, revenue: n(r.revenue), visits: n(r.visits) }));
}

/** Share of working time that is booked this week (Monday to Sunday), per active master. */
export async function utilization(db: Db) {
  const { rows } = await db.query(
    `WITH days AS (
       SELECT d::date AS day FROM generate_series(date_trunc('week', localtimestamp), date_trunc('week', localtimestamp) + interval '6 days', interval '1 day') d
     ), cap AS (
       SELECT m.master_id, m.full_name, SUM(EXTRACT(EPOCH FROM (m.work_end - m.work_start)) / 60) AS minutes
         FROM masters m JOIN days ON EXTRACT(DOW FROM days.day)::smallint = ANY (m.work_days)
        WHERE m.is_active GROUP BY m.master_id, m.full_name
     ), busy AS (
       SELECT a.master_id, SUM(EXTRACT(EPOCH FROM (a.end_at - a.start_at)) / 60) AS minutes
         FROM appointments a
        WHERE a.status <> 'Cancelled' AND a.start_at >= date_trunc('week', localtimestamp) AND a.start_at < date_trunc('week', localtimestamp) + interval '7 days'
        GROUP BY a.master_id
     )
     SELECT cap.master_id AS id, cap.full_name, cap.minutes AS capacity_min, COALESCE(busy.minutes, 0) AS booked_min
       FROM cap LEFT JOIN busy ON busy.master_id = cap.master_id`,
  );
  return rows
    .map((r) => {
      const cap = n(r.capacity_min);
      const booked = n(r.booked_min);
      return { id: r.id as string, full_name: r.full_name as string, capacity_min: cap, booked_min: booked, pct: cap ? Math.min(100, Math.round((100 * booked) / cap)) : 0 };
    })
    .sort((a, b) => b.pct - a.pct || a.full_name.localeCompare(b.full_name));
}

/** The five services that brought the most money in the last 30 days. */
export async function topServices(db: Db) {
  const { rows } = await db.query(
    `SELECT s.service_code AS id, s.name, COUNT(*) AS visits, SUM(s.price_kzt) AS revenue
       FROM appointments a JOIN services s ON s.service_code = a.service_code
      WHERE a.status = 'Completed' AND a.start_at >= current_date - 29 AND a.start_at < localtimestamp
      GROUP BY s.service_code, s.name ORDER BY revenue DESC, visits DESC LIMIT 5`,
  );
  return rows.map((r) => ({ id: r.id as string, name: r.name as string, visits: n(r.visits), revenue: n(r.revenue) }));
}

/** What the AI did in the last 30 days. */
export async function aiWork(db: Db) {
  const { rows } = await db.query(
    `SELECT
       (SELECT COUNT(*) FROM conversations c
         WHERE c.updated_at >= now() - interval '30 days' AND c.stage <> 'Spam' AND NOT c.needs_human
           AND EXISTS (SELECT 1 FROM messages m WHERE m.conversation_id = c.conversation_id AND m.sender = 'ai')
           AND NOT EXISTS (SELECT 1 FROM messages m WHERE m.conversation_id = c.conversation_id AND m.sender = 'admin')) AS closed_by_ai,
       (SELECT COUNT(*) FROM conversations c WHERE c.updated_at >= now() - interval '30 days' AND c.stage <> 'Spam') AS chats,
       (SELECT COUNT(*) FROM appointments a WHERE a.source <> 'Admin' AND a.created_at >= now() - interval '30 days') AS booked_by_ai,
       (SELECT COUNT(DISTINCT r.conversation_id) FROM ai_runs r WHERE r.outcome = 'handoff' AND r.created_at >= now() - interval '30 days') AS handed_to_human`,
  );
  const r = rows[0];
  return { closed_by_ai: n(r.closed_by_ai), chats: n(r.chats), booked_by_ai: n(r.booked_by_ai), handed_to_human: n(r.handed_to_human) };
}

/** Masters whose working days include today, with their visits of the day. */
export async function workingToday(db: Db) {
  const { rows } = await db.query(
    `SELECT m.master_id AS id, m.full_name, m.specialization,
            to_char(m.work_start, 'HH24:MI') AS work_start, to_char(m.work_end, 'HH24:MI') AS work_end,
            COUNT(a.appointment_id) FILTER (WHERE a.status <> 'Cancelled') AS visits,
            MIN(to_char(a.start_at, 'HH24:MI')) FILTER (WHERE a.status IN ('Booked', 'Confirmed') AND a.start_at >= localtimestamp) AS next_at
       FROM masters m
       LEFT JOIN appointments a ON a.master_id = m.master_id AND a.start_at >= current_date AND a.start_at < current_date + 1
      WHERE m.is_active AND EXTRACT(DOW FROM current_date)::smallint = ANY (m.work_days)
      GROUP BY m.master_id ORDER BY m.work_start, m.full_name`,
  );
  return rows.map((r) => ({ ...r, visits: n(r.visits) })) as {
    id: string; full_name: string; specialization: string; work_start: string; work_end: string; visits: number; next_at: string | null;
  }[];
}

/** Masters by revenue of their completed visits this month. */
export async function masterRating(db: Db) {
  const { rows } = await db.query(
    `SELECT m.master_id AS id, m.full_name, COUNT(a.appointment_id) AS visits, COALESCE(SUM(s.price_kzt), 0) AS revenue
       FROM masters m
       LEFT JOIN appointments a ON a.master_id = m.master_id AND a.status = 'Completed'
                               AND a.start_at >= date_trunc('month', localtimestamp) AND a.start_at < localtimestamp
       LEFT JOIN services s ON s.service_code = a.service_code
      WHERE m.is_active
      GROUP BY m.master_id ORDER BY revenue DESC, m.full_name`,
  );
  return rows.map((r) => ({ id: r.id as string, full_name: r.full_name as string, visits: n(r.visits), revenue: n(r.revenue) }));
}

export interface AuditEntry {
  id: number;
  at: string;
  actor: { name: string; role: string } | null;
  entity: string;
  record_id: string;
  action: string;
  name: string | null;
  from: string | null;
  to: string | null;
}

/**
 * The latest rows of the audit log, as "who, what, when". Only the fields
 * the panel shows leave the database row, never the whole old/new copy.
 */
export async function auditLog(db: Db, businessId: string, limit = 20): Promise<AuditEntry[]> {
  const { rows } = await db.query(
    `SELECT l.audit_id AS id, to_char(l.changed_at, 'YYYY-MM-DD HH24:MI') AS at, l.table_name, l.record_id, l.action,
            l.old_row, l.new_row, u.full_name AS actor_name, u.role AS actor_role,
            COALESCE(t.full_name, l.old_row ->> 'full_name', l.new_row ->> 'full_name') AS user_name,
            COALESCE(l.old_row ->> 'display_name', l.new_row ->> 'display_name', c.display_name) AS client_name
       FROM audit_log l
       LEFT JOIN public.users u ON u.business_id = $2 AND u.user_id::text = l.actor
       LEFT JOIN public.users t ON l.table_name = 'users' AND t.business_id = $2 AND t.user_id::text = l.record_id
       LEFT JOIN appointments ap ON l.table_name = 'appointments' AND ap.appointment_id = l.record_id
       LEFT JOIN clients c ON c.client_id = COALESCE(l.new_row ->> 'client_id', l.old_row ->> 'client_id', ap.client_id)
      -- What people did, plus deletions and cancellations by anyone (the AI or a client in a chat).
      -- Routine rows written by the system (a payment link, a booking from a chat) stay in the table but not on the panel.
      WHERE l.actor IS NOT NULL OR l.action = 'DELETE'
         OR (l.table_name = 'appointments' AND l.action = 'UPDATE' AND l.new_row ->> 'status' = 'Cancelled' AND l.old_row ->> 'status' IS DISTINCT FROM 'Cancelled')
      ORDER BY l.changed_at DESC, l.audit_id DESC
      LIMIT $1`,
    [limit, businessId],
  );
  return rows.map((r) => {
    const o = (r.old_row ?? {}) as Record<string, unknown>;
    const w = (r.new_row ?? {}) as Record<string, unknown>;
    let action = r.action === "INSERT" ? "created" : r.action === "DELETE" ? "deleted" : "updated";
    let from: string | null = null;
    let to: string | null = null;
    if (r.action === "UPDATE" && r.table_name === "users" && o.role !== w.role) {
      action = "role";
      from = String(o.role ?? "");
      to = String(w.role ?? "");
    } else if (r.action === "UPDATE" && (r.table_name === "appointments" || r.table_name === "payments") && o.status !== w.status) {
      action = w.status === "Cancelled" ? "cancelled" : "status";
      from = String(o.status ?? "");
      to = String(w.status ?? "");
    } else if (r.action === "UPDATE" && r.table_name === "appointments" && !o.arrived_at && w.arrived_at) {
      action = "arrived";
    } else if (r.action === "INSERT" && r.table_name === "users") {
      action = "invited";
      to = String(w.role ?? "");
    }
    const name = r.table_name === "users" ? r.user_name : r.client_name;
    return {
      id: n(r.id),
      at: r.at,
      actor: r.actor_name ? { name: r.actor_name, role: r.actor_role } : null,
      entity: r.table_name,
      record_id: r.record_id,
      action,
      name: name ?? null,
      from,
      to,
    };
  });
}

/** Visits of a period for the owner's CSV report. */
export async function visitsReport(db: Db, from: string, to: string) {
  const { rows } = await db.query(
    `SELECT a.appointment_id AS id, to_char(a.start_at, 'YYYY-MM-DD') AS date, to_char(a.start_at, 'HH24:MI') AS time,
            c.display_name AS client, m.full_name AS master, s.name AS service, a.status, a.source, s.price_kzt AS price
       FROM appointments a
       JOIN clients c ON c.client_id = a.client_id
       JOIN masters m ON m.master_id = a.master_id
       JOIN services s ON s.service_code = a.service_code
      WHERE a.start_at >= $1::date AND a.start_at < $2::date + 1
      ORDER BY a.start_at, a.appointment_id`,
    [from, to],
  );
  return rows.map((r) => ({ ...r, price: n(r.price) })) as {
    id: string; date: string; time: string; client: string; master: string; service: string; status: string; source: string; price: number;
  }[];
}

/* ------------------------------------------------------------------ admin */

export interface DayVisit {
  id: string;
  master_id: string;
  client_id: string;
  client: string;
  service: string;
  start: string;
  end: string;
  status: string;
  source: string;
  arrived: boolean;
}

/** Every visit of today that is not cancelled, all masters. */
export async function visitsToday(db: Db, masterId: string | null = null): Promise<DayVisit[]> {
  const { rows } = await db.query<DayVisit>(
    `SELECT a.appointment_id AS id, a.master_id, a.client_id, c.display_name AS client, s.name AS service,
            to_char(a.start_at, 'HH24:MI') AS start, to_char(a.end_at, 'HH24:MI') AS "end",
            a.status, a.source, a.arrived_at IS NOT NULL AS arrived
       FROM appointments a
       JOIN clients c ON c.client_id = a.client_id
       JOIN services s ON s.service_code = a.service_code
      WHERE a.start_at >= current_date AND a.start_at < current_date + 1 AND a.status <> 'Cancelled'
        AND ($1::text IS NULL OR a.master_id = $1)
      ORDER BY a.start_at, a.appointment_id`,
    [masterId],
  );
  return rows;
}

/** Chats a person should look at: waiting for a person, the client wrote last, or still in dialog with the AI. */
export async function inbox(db: Db) {
  const { rows } = await db.query(
    `SELECT c.conversation_id AS id, c.messenger, c.contact_name AS contact, c.client_id, c.stage, c.ai_enabled, c.needs_human,
            lm.sender AS last_from, left(lm.body, 160) AS last_text,
            to_char(lm.created_at, 'YYYY-MM-DD"T"HH24:MI:SS.MSOF') AS last_at
       FROM conversations c
       CROSS JOIN LATERAL (
         SELECT m.sender, m.body, m.created_at FROM messages m
          WHERE m.conversation_id = c.conversation_id AND m.sender <> 'system'
          ORDER BY m.message_id DESC LIMIT 1
       ) lm
      WHERE c.stage NOT IN ('Spam', 'Lost', 'Visited')
        AND (c.needs_human OR c.updated_at >= now() - interval '3 days')
        AND (c.needs_human OR lm.sender = 'client' OR (lm.sender IN ('ai', 'pay') AND c.stage IN ('New', 'In dialog')))
      ORDER BY c.needs_human DESC, lm.created_at DESC
      LIMIT 30`,
  );
  return rows.map((r) => ({
    id: r.id as string,
    messenger: r.messenger as string,
    contact: r.contact as string,
    client_id: r.client_id as string | null,
    stage: r.stage as string,
    last_from: r.last_from as string,
    last_text: r.last_text as string,
    last_at: r.last_at as string,
    // The AI answered last, or nobody did yet and the chat waits for a person.
    state: !r.needs_human && r.last_from !== "client" ? "ai_answered" : "human",
    ai_enabled: r.ai_enabled as boolean,
  }));
}

const VISIT_ROW = `a.appointment_id AS id, to_char(a.start_at, 'YYYY-MM-DD HH24:MI') AS start_datetime, a.status,
  c.client_id, c.display_name AS client, COALESCE(c.phone, '') AS phone, s.name AS service, m.full_name AS master`;
const VISIT_JOINS = `JOIN clients c ON c.client_id = a.client_id
  JOIN services s ON s.service_code = a.service_code
  JOIN masters m ON m.master_id = a.master_id`;

export interface TaskVisit { id: string; start_datetime: string; status: string; client_id: string; client: string; phone: string; service: string; master: string }

/** The administrator's to-do list for the day, straight from the data. */
export async function adminTasks(db: Db) {
  const [confirm, callbacks, reminders, late, noShows] = await Promise.all([
    // Booked, not confirmed yet, from now to the end of tomorrow.
    db.query<TaskVisit>(
      `SELECT ${VISIT_ROW} FROM appointments a ${VISIT_JOINS}
        WHERE a.status = 'Booked' AND a.start_at >= localtimestamp AND a.start_at < current_date + 2
        ORDER BY a.start_at LIMIT 20`,
    ),
    // A no-show or a cancellation in the last week (or a cancelled visit of the next week), and no new booking since.
    db.query<TaskVisit>(
      `SELECT * FROM (
         SELECT DISTINCT ON (a.client_id) ${VISIT_ROW} FROM appointments a ${VISIT_JOINS}
          WHERE a.status IN ('No-show', 'Cancelled') AND a.start_at >= current_date - 7 AND a.start_at < current_date + 8
            AND NOT EXISTS (SELECT 1 FROM appointments b WHERE b.client_id = a.client_id AND b.start_at > a.start_at
                              AND b.status IN ('Booked', 'Confirmed', 'Completed'))
          ORDER BY a.client_id, a.start_at DESC
       ) x ORDER BY x.start_datetime DESC LIMIT 20`,
    ),
    // Confirmed visits in the next 24 hours that no reminder has reached yet
    // (a booking still to confirm is in the list above: that call is the reminder).
    db.query<TaskVisit>(
      `SELECT ${VISIT_ROW} FROM appointments a ${VISIT_JOINS}
        WHERE a.status = 'Confirmed' AND a.start_at >= localtimestamp AND a.start_at < localtimestamp + interval '24 hours'
          AND NOT EXISTS (SELECT 1 FROM appointment_reminders r WHERE r.appointment_id = a.appointment_id AND r.outcome = 'sent')
        ORDER BY a.start_at LIMIT 20`,
    ),
    // Today, started more than 15 minutes ago, the client has not arrived and nobody closed the visit.
    db.query<TaskVisit>(
      `SELECT ${VISIT_ROW} FROM appointments a ${VISIT_JOINS}
        WHERE a.status IN ('Booked', 'Confirmed') AND a.arrived_at IS NULL
          AND a.start_at >= current_date AND a.start_at < localtimestamp - interval '15 minutes'
        ORDER BY a.start_at LIMIT 20`,
    ),
    db.query<{ n: number }>(`SELECT COUNT(*) AS n FROM appointments a WHERE a.status = 'No-show' AND a.start_at >= current_date AND a.start_at < current_date + 1`),
  ]);
  return { confirm: confirm.rows, callbacks: callbacks.rows, reminders: reminders.rows, late: late.rows, no_shows_today: n(noShows.rows[0]?.n) };
}

/* ------------------------------------------------------------------ master */

export async function masterCard(db: Db, masterId: string) {
  const { rows } = await db.query(
    `SELECT master_id AS id, full_name, specialization, to_char(work_start, 'HH24:MI') AS work_start,
            to_char(work_end, 'HH24:MI') AS work_end, work_days AS days, is_active
       FROM masters WHERE master_id = $1`,
    [masterId],
  );
  return (rows[0] ?? null) as { id: string; full_name: string; specialization: string; work_start: string; work_end: string; days: number[]; is_active: boolean } | null;
}

/** The master's own visits of the next 7 days (today included), not cancelled. */
export async function masterWeek(db: Db, masterId: string) {
  const { rows } = await db.query(
    `SELECT a.appointment_id AS id, to_char(a.start_at, 'YYYY-MM-DD') AS date, to_char(a.start_at, 'HH24:MI') AS start,
            to_char(a.end_at, 'HH24:MI') AS "end", a.status, s.name AS service, c.display_name AS client
       FROM appointments a
       JOIN services s ON s.service_code = a.service_code
       JOIN clients c ON c.client_id = a.client_id
      WHERE a.master_id = $1 AND a.status <> 'Cancelled' AND a.start_at >= current_date AND a.start_at < current_date + 7
      ORDER BY a.start_at`,
    [masterId],
  );
  return rows as { id: string; date: string; start: string; end: string; status: string; service: string; client: string }[];
}

/** The client of the master's next visit: notes and the visits with this master before it. */
export async function masterClient(db: Db, masterId: string, clientId: string, before: string) {
  const [card, history] = await Promise.all([
    db.query<{ display_name: string; notes: string }>(`SELECT display_name, notes FROM clients WHERE client_id = $1`, [clientId]),
    db.query(
      `SELECT to_char(a.start_at, 'YYYY-MM-DD') AS date, s.name AS service, a.status
         FROM appointments a JOIN services s ON s.service_code = a.service_code
        WHERE a.master_id = $1 AND a.client_id = $2 AND a.start_at < $3::timestamp AND a.status <> 'Cancelled'
        ORDER BY a.start_at DESC LIMIT 5`,
      [masterId, clientId, before],
    ),
  ]);
  const visits = await db.query<{ n: number }>(
    `SELECT COUNT(*) AS n FROM appointments WHERE master_id = $1 AND client_id = $2 AND status = 'Completed'`,
    [masterId, clientId],
  );
  return {
    notes: card.rows[0]?.notes ?? "",
    history: history.rows as { date: string; service: string; status: string }[],
    completed_visits: n(visits.rows[0]?.n),
  };
}

/** The master's own month: clients served, visits, money from them, no-shows. */
export async function masterMonth(db: Db, masterId: string) {
  const { rows } = await db.query(
    `SELECT COUNT(DISTINCT a.client_id) FILTER (WHERE a.status = 'Completed') AS clients,
            COUNT(*) FILTER (WHERE a.status = 'Completed') AS visits,
            COALESCE(SUM(s.price_kzt) FILTER (WHERE a.status = 'Completed'), 0) AS earned,
            COUNT(*) FILTER (WHERE a.status = 'No-show') AS no_shows
       FROM appointments a JOIN services s ON s.service_code = a.service_code
      WHERE a.master_id = $1 AND a.start_at >= date_trunc('month', localtimestamp) AND a.start_at < date_trunc('month', localtimestamp) + interval '1 month'`,
    [masterId],
  );
  const r = rows[0];
  return { clients: n(r.clients), visits: n(r.visits), earned: n(r.earned), no_shows: n(r.no_shows) };
}

/** The business's own clock, read once per panel so every block agrees. */
export async function clock(db: Db): Promise<{ today: string; now: string; dow: number }> {
  const { rows } = await db.query(`SELECT to_char(localtimestamp, 'YYYY-MM-DD') AS today, to_char(localtimestamp, 'YYYY-MM-DD HH24:MI') AS now, EXTRACT(DOW FROM current_date)::int AS dow`);
  return rows[0];
}
