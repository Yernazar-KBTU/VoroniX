import { Router } from "express";
import { requirePermission } from "../auth/rbac.js";
import { ownCardOnly } from "../auth/rbac-policy.js";
import { pool, tx } from "../db/pool.js";
import { notFound } from "../lib/errors.js";
import { bus } from "../realtime/bus.js";
import * as catalog from "../repositories/catalog.repo.js";
import { claudeAvailable, geminiAvailable } from "../ai/runner.js";
import { voronixAiAvailable } from "../ai/voronixai-agent.js";
import { getSettings, saveSettings } from "../repositories/settings.repo.js";
import { MasterBody, ServiceBody, ServiceCode, SettingsBody } from "./schemas.js";
import { requireTenant } from "../tenancy/context.js";
import { renameBusiness } from "../tenancy/tenants.js";

export const catalogRouter = Router();

catalogRouter.get("/settings", requirePermission("settings:read"), async (_req, res) => {
  res.json(await getSettings(pool));
});

catalogRouter.put("/settings", requirePermission("settings:manage"), async (req, res) => {
  const body = SettingsBody.parse(req.body);
  if (body.ai_engine === "claude" && !claudeAvailable())
    return void res.status(400).json({ error: "claude_key_missing", message: "Connect Claude with an Anthropic key on the Integrations page first." });
  if (body.ai_engine === "gemini" && !geminiAvailable())
    return void res.status(400).json({ error: "gemini_key_missing", message: "Connect Gemini with a Google AI Studio API key on the Integrations page first." });
  if (body.ai_engine === "voronixai" && !voronixAiAvailable())
    return void res.status(400).json({ error: "voronixai_missing", message: "VoroniX.ai is not connected: set VORONIXAI_URL and VORONIXAI_KEY on the server." });
  const saved = await saveSettings(pool, body);
  await renameBusiness(requireTenant(), saved.name);
  bus.changed("settings");
  res.json(saved);
});

catalogRouter.get("/services", async (_req, res) => {
  res.json(await catalog.listServices(pool));
});

/** Create or update a service by its code. */
catalogRouter.put("/services/:code", requirePermission("catalog:write"), async (req, res) => {
  const code = ServiceCode.parse(req.params.code);
  const body = ServiceBody.parse(req.body);
  const existed = await catalog.getService(pool, code);
  const saved = await catalog.upsertService(pool, { id: code, ...body });
  bus.changed("services");
  res.status(existed ? 200 : 201).json(saved);
});

/** Staff cards: all of them for the front desk, only his own for a master (team:read decides). */
catalogRouter.get("/masters", async (req, res) => {
  res.json(ownCardOnly(req.user, await catalog.listMasters(pool), (m) => m.id));
});

catalogRouter.get("/master-services", async (req, res) => {
  res.json(ownCardOnly(req.user, await catalog.listMasterServices(pool), (m) => m.master_id));
});

catalogRouter.post("/masters", requirePermission("catalog:write"), async (req, res) => {
  const { service_codes, ...m } = MasterBody.parse(req.body);
  const saved = await tx(async (c) => {
    const row = await catalog.saveMaster(c, m);
    if (service_codes) await catalog.setMasterServices(c, row.id, service_codes);
    return row;
  });
  bus.changed("masters", "master_services");
  res.status(201).json(saved);
});

catalogRouter.put("/masters/:id", requirePermission("catalog:write"), async (req, res) => {
  const { service_codes, ...m } = MasterBody.parse(req.body);
  const saved = await tx(async (c) => {
    if (!(await catalog.getMaster(c, req.params.id))) throw notFound("Master");
    const row = await catalog.saveMaster(c, { ...m, id: req.params.id });
    if (service_codes) await catalog.setMasterServices(c, row.id, service_codes);
    return row;
  });
  bus.changed("masters", "master_services");
  res.json(saved);
});
