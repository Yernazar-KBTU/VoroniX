// Live demo: virtual clients book through the chats while the owner watches.
// Owner only (permission users:manage, checked in app.ts for /api/demo).
import { Router } from "express";
import { z } from "zod";
import { HttpError } from "../lib/errors.js";
import { MAX_CLIENTS, clearSimulation, simulationStatus, startSimulation, stopSimulation } from "../services/simulation.service.js";

export const simulationRouter = Router();

const StartBody = z.object({
  clients: z.coerce.number().int().min(1).max(MAX_CLIENTS).default(MAX_CLIENTS),
  spread_seconds: z.coerce.number().int().min(0).max(600).default(120),
});

simulationRouter.get("/demo/simulation", (_req, res) => {
  res.json(simulationStatus());
});

simulationRouter.post("/demo/simulation", async (req, res) => {
  const body = StartBody.parse(req.body ?? {});
  try {
    res.status(202).json(await startSimulation({ clients: body.clients, spreadSeconds: body.spread_seconds }));
  } catch (err) {
    throw new HttpError(400, (err as Error).message, "simulation");
  }
});

simulationRouter.post("/demo/simulation/stop", (_req, res) => {
  res.json(stopSimulation());
});

simulationRouter.delete("/demo/simulation", async (_req, res) => {
  try {
    res.json(await clearSimulation());
  } catch (err) {
    throw new HttpError(409, (err as Error).message, "simulation");
  }
});
