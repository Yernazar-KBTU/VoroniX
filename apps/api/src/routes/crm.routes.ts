import { Router } from "express";
import { z } from "zod";
import { requirePermission } from "../auth/rbac.js";
import { can, ownRowsOnly, type Permission } from "../auth/rbac-policy.js";
import { config } from "../config.js";
import { pool } from "../db/pool.js";
import { readIdempotencyKey } from "../lib/idempotency.js";
import { conflict, notFound } from "../lib/errors.js";
import { bus } from "../realtime/bus.js";
import * as appts from "../repositories/appointments.repo.js";
import * as clients from "../repositories/clients.repo.js";
import * as knowledge from "../repositories/knowledge.repo.js";
import { listPayments } from "../repositories/payments.repo.js";
import * as search from "../repositories/search.repo.js";
import * as booking from "../services/booking.service.js";
import { replyTo } from "../ai/runner.js";
import { AppointmentBody, ClientBody, KnowledgeBody, SlotsQuery, StatusBody } from "./schemas.js";

export const crmRouter = Router();

/** Optional body of a refund: without it the whole remaining amount is refunded. */
const RefundBody = z.object({
  amount_kzt: z.number().int().positive().optional(),
  reason: z.string().trim().min(3).max(200).optional(),
});

/* global search in the top bar: clients, services and visits */
const SearchQuery = z.object({ q: z.string().trim().min(2).max(60) });
crmRouter.get("/search", async (req, res) => {
  const { q } = SearchQuery.parse(req.query);
  const user = req.user;
  // Same rules as the lists themselves: without the right to clients, no client hits.
  const may = (...p: Permission[]) => !config.AUTH_REQUIRED || !user || p.some((x) => can(user.role, x));
  const onlyMaster = user?.role === "master" ? (user.master_id ?? "") : null;
  const [clientHits, services, visits] = await Promise.all([
    may("clients:read") ? search.searchClients(pool, q) : [],
    search.searchServices(pool, q),
    may("appointments:read", "appointments:own") ? search.searchVisits(pool, q, onlyMaster) : [],
  ]);
  res.json({ q, clients: clientHits, services, visits });
});

/* clients */
crmRouter.get("/clients", requirePermission("clients:read"), async (_req, res) => {
  res.json(await clients.listClients(pool));
});
crmRouter.get("/client-channels", requirePermission("clients:read"), async (_req, res) => {
  res.json(await clients.listChannels(pool));
});
crmRouter.post("/clients", requirePermission("clients:write"), async (req, res) => {
  const c = await clients.createClient(pool, ClientBody.parse(req.body));
  bus.changed("clients");
  res.status(201).json(c);
});
crmRouter.patch("/clients/:id", requirePermission("clients:write"), async (req, res) => {
  const c = await clients.updateClient(pool, req.params.id, ClientBody.partial().parse(req.body));
  if (!c) throw notFound("Client");
  bus.changed("clients");
  res.json(c);
});

/** Removes a client card (owner only). The audit log trigger records who did it. A client with visits keeps the card. */
crmRouter.delete("/clients/:id", requirePermission("clients:delete"), async (req, res) => {
  const id = z.string().regex(/^CL-\d+$/, "not a client id").parse(req.params.id);
  const visits = await pool.query(`SELECT 1 FROM appointments WHERE client_id = $1 LIMIT 1`, [id]);
  if (visits.rowCount) throw conflict("This client has visits in the history, so the card cannot be deleted.", "client_has_visits");
  const { rowCount } = await pool.query(`DELETE FROM clients WHERE client_id = $1`, [id]);
  if (!rowCount) throw notFound("Client");
  bus.changed("clients", "client_channels", "conversations");
  res.status(204).end();
});

/* appointments */
crmRouter.get("/appointments", requirePermission("appointments:read", "appointments:own"), async (req, res) => {
  const q = req.query as Record<string, string | undefined>;
  const rows = await appts.listAppointments(pool, { from: q.from, to: q.to, client_id: q.client_id });
  res.json(ownRowsOnly(req.user, rows)); // a master gets only his own visits
});
crmRouter.get("/appointments/free-slots", requirePermission("appointments:read"), async (req, res) => {
  const q = SlotsQuery.parse(req.query);
  res.json(await booking.findFreeSlots(pool, q.service_code, q.date, q.master_id));
});
crmRouter.post("/appointments", requirePermission("appointments:write"), async (req, res) => {
  const body = AppointmentBody.parse(req.body);
  res.status(201).json(await booking.createBooking({ ...body, source: "Admin" }, { strict: false }));
});
crmRouter.put("/appointments/:id", requirePermission("appointments:write"), async (req, res) => {
  res.json(await booking.updateBooking(req.params.id, AppointmentBody.parse(req.body)));
});
crmRouter.patch("/appointments/:id/status", requirePermission("appointments:write"), async (req, res) => {
  res.json(await booking.changeStatus(req.params.id, StatusBody.parse(req.body).status));
});

/* payments */
crmRouter.get("/payments", requirePermission("payments:read"), async (_req, res) => {
  res.json(await listPayments(pool));
});
/** Client paid (demo payment button, or a payment provider webhook). Header Idempotency-Key makes a repeat safe. */
crmRouter.post("/payments/:id/pay", requirePermission("payments:pay"), async (req, res) => {
  const { payment, conversations } = await booking.markPaid(
    req.params.id,
    req.body?.method ?? booking.defaultPayMethod(),
    undefined,
    readIdempotencyKey(req),
  );
  res.json(payment);
  for (const id of conversations) {
    const { rows } = await pool.query<{ ai_enabled: boolean }>(`SELECT ai_enabled FROM conversations WHERE conversation_id = $1`, [id]);
    if (rows[0]?.ai_enabled) void replyTo(id);
  }
});
crmRouter.post("/payments/:id/refund", requirePermission("payments:refund"), async (req, res) => {
  const body = RefundBody.parse(req.body ?? {});
  res.json(await booking.refund(req.params.id, { ...body, by: req.user?.id, idempotencyKey: readIdempotencyKey(req) }));
});
crmRouter.post("/appointments/:id/full-payment", requirePermission("payments:pay"), async (req, res) => {
  res.status(201).json(await booking.takeFullPayment(req.params.id, req.body?.method ?? "Card"));
});

/* knowledge base */
crmRouter.get("/knowledge", requirePermission("knowledge:read"), async (_req, res) => {
  res.json(await knowledge.listKnowledge(pool));
});
crmRouter.post("/knowledge", requirePermission("knowledge:write"), async (req, res) => {
  const k = await knowledge.createKnowledge(pool, KnowledgeBody.parse(req.body));
  bus.changed("knowledge");
  res.status(201).json(k);
});
crmRouter.put("/knowledge/:id", requirePermission("knowledge:write"), async (req, res) => {
  const k = await knowledge.updateKnowledge(pool, req.params.id, KnowledgeBody.parse(req.body));
  if (!k) throw notFound("Knowledge entry");
  bus.changed("knowledge");
  res.json(k);
});
crmRouter.delete("/knowledge/:id", requirePermission("knowledge:write"), async (req, res) => {
  if (!(await knowledge.deleteKnowledge(pool, req.params.id))) throw notFound("Knowledge entry");
  bus.changed("knowledge");
  res.status(204).end();
});
