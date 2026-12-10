// "Delete my account", for everyone who signs in. An employee (or one of
// several owners) removes only their own sign-in. The last owner removes the
// whole business: its schema with every client, chat, visit and payment, its
// people and their sessions. The person confirms by typing their email.
import type { Request, Response } from "express";
import { pool } from "../db/pool.js";
import { HttpError } from "../lib/errors.js";
import { logger } from "../lib/logger.js";
import { forgetBusiness } from "../integrations/manager.js";
import { stopSimulation } from "../services/simulation.service.js";
import { schemaFor, withTenant } from "../tenancy/context.js";
import { tenantOf } from "../tenancy/tenants.js";
import { normEmail, sessionFor, sessionsOf, writeTokens } from "./auth.service.js";

/** What deleting this account would remove: just the person, or the whole business. */
export async function deletionScope(req: Request): Promise<{ scope: "user" | "business"; email: string; business: string }> {
  const current = await sessionFor(req);
  if (!current) throw new HttpError(401, "Please sign in.", "unauthorized");
  const { user, business } = current.found;
  return { scope: await isLastOwner(user.business_id, user.id, user.role) ? "business" : "user", email: user.email, business: business.name };
}

async function isLastOwner(businessId: string, userId: string, role: string): Promise<boolean> {
  if (role !== "owner") return false;
  const { rows } = await pool.query<{ n: string }>(`SELECT count(*) AS n FROM public.users WHERE business_id = $1 AND role = 'owner' AND user_id <> $2`, [businessId, userId]);
  return Number(rows[0].n) === 0;
}

export async function deleteAccount(req: Request, res: Response, confirmEmail: string): Promise<{ deleted: "user" | "business" }> {
  const current = await sessionFor(req);
  if (!current) throw new HttpError(401, "Please sign in.", "unauthorized");
  const { user, business } = current.found;
  if (normEmail(confirmEmail) !== normEmail(user.email)) throw new HttpError(400, "Type your email exactly as shown to confirm.", "confirm_mismatch");
  const wholeBusiness = await isLastOwner(user.business_id, user.id, user.role);
  const tenant = tenantOf(business);

  if (wholeBusiness) {
    await withTenant(tenant, async () => {
      stopSimulation();
      await forgetBusiness().catch((err) => logger.warn({ err, business: tenant.id }, "could not stop integrations of a deleted business"));
    });
    const c = await pool.connect();
    try {
      await c.query("BEGIN");
      await c.query(`DROP SCHEMA IF EXISTS "${schemaFor(tenant.id)}" CASCADE`);
      await c.query(`DELETE FROM public.businesses WHERE business_id = $1`, [tenant.id]); // people, sessions and links go with it
      await c.query("COMMIT");
    } catch (err) {
      await c.query("ROLLBACK").catch(() => {});
      throw err;
    } finally {
      c.release();
    }
    logger.warn({ business: tenant.id, by: user.id }, "business deleted by its owner");
  } else {
    await withTenant(tenant, () =>
      pool.query(`INSERT INTO audit_log (table_name, record_id, action, old_row, new_row) VALUES ('users', $1, 'DELETE', $2, NULL)`, [
        user.id,
        { email: user.email, full_name: user.full_name, role: user.role, changed_by: user.id, note: "deleted their own account" },
      ]),
    );
    await pool.query(`DELETE FROM public.users WHERE user_id = $1`, [user.id]); // sessions go with it
    logger.info({ business: tenant.id, user: user.id }, "account deleted by its owner");
  }
  // The browser keeps its other accounts.
  writeTokens(res, (await sessionsOf(req.headers.cookie)).map((s) => s.token));
  return { deleted: wholeBusiness ? "business" : "user" };
}
