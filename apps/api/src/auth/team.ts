// Team and roles: the owner's admin panel for the people who sign in to the
// business. The owner adds a person with a role, changes roles and removes
// access. A new person gets an email with a link to set their own password, so
// the owner never sees or sends a password.
import { createHash, randomBytes } from "node:crypto";
import { config } from "../config.js";
import { pool, tx } from "../db/pool.js";
import { HttpError, notFound } from "../lib/errors.js";
import { logger } from "../lib/logger.js";
import { buttonMail, mailer } from "../lib/mailer.js";
import { bus } from "../realtime/bus.js";
import { hashPassword } from "./password.js";
import type { Role } from "./rbac-policy.js";

/** Roles an owner can give. 'staff' is the old pre-RBAC role and is not offered any more. */
export const ASSIGNABLE_ROLES = ["owner", "admin", "accountant", "master"] as const satisfies readonly Role[];
export type AssignableRole = (typeof ASSIGNABLE_ROLES)[number];

/** An invite link works for three days: long enough for a weekend. */
const INVITE_MINUTES = 3 * 24 * 60;

export interface Member {
  id: string;
  email: string;
  full_name: string;
  role: Role;
  master_id: string | null;
  created_at: string;
  last_login_at: string | null;
  status: "active" | "invited";
}

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

const MEMBER = `u.user_id AS id, u.email, u.full_name, u.role, u.master_id,
  to_char(u.created_at, 'YYYY-MM-DD HH24:MI') AS created_at,
  to_char(u.last_login_at, 'YYYY-MM-DD HH24:MI') AS last_login_at,
  CASE WHEN u.last_login_at IS NULL AND u.email_verified_at IS NULL THEN 'invited' ELSE 'active' END AS status`;

export async function listMembers(businessId: string): Promise<Member[]> {
  const { rows } = await pool.query<Member>(
    `SELECT ${MEMBER} FROM public.users u WHERE u.business_id = $1
      ORDER BY CASE u.role WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 WHEN 'accountant' THEN 2 ELSE 3 END, u.full_name`,
    [businessId],
  );
  return rows;
}

async function memberOf(businessId: string, id: string): Promise<Member> {
  const { rows } = await pool.query<Member>(`SELECT ${MEMBER} FROM public.users u WHERE u.business_id = $1 AND u.user_id = $2`, [businessId, id]);
  if (!rows[0]) throw notFound("Team member");
  return rows[0];
}

/** A master login must point at a real staff card of this business, or it would see nobody's visits. */
async function checkMasterLink(role: AssignableRole, masterId: string | null | undefined): Promise<string | null> {
  if (role !== "master") return null;
  if (!masterId) throw new HttpError(400, "Pick the staff card this person works as.", "master_required");
  const found = await pool.query(`SELECT 1 FROM masters WHERE master_id = $1`, [masterId]);
  if (found.rowCount !== 1) throw new HttpError(400, "There is no staff card with this ID.", "master_not_found");
  return masterId;
}

/** Writes the change to the business's audit log (Alua's table), without secrets. */
async function audit(action: "INSERT" | "UPDATE" | "DELETE", id: string, oldRow: Partial<Member> | null, newRow: Partial<Member> | null, by: string) {
  await pool.query(`INSERT INTO audit_log (table_name, record_id, action, old_row, new_row) VALUES ('users', $1, $2, $3, $4)`, [
    id,
    action,
    oldRow && { ...oldRow, changed_by: by },
    newRow && { ...newRow, changed_by: by },
  ]);
}

export async function addMember(
  businessId: string,
  actor: { id: string; full_name: string },
  businessName: string,
  input: { email: string; full_name: string; role: AssignableRole; master_id?: string | null },
): Promise<Member & { invite: { emailed: boolean; link: string; error: string | null } }> {
  const email = input.email.trim().toLowerCase();
  const masterId = await checkMasterLink(input.role, input.master_id);
  const taken = await pool.query(`SELECT 1 FROM public.users WHERE email = $1`, [email]);
  if (taken.rowCount) throw new HttpError(409, "This email already has a VoroniX account.", "email_taken");

  const token = randomBytes(32).toString("base64url");
  // Nobody knows this password: the person sets their own through the invite link.
  const unusable = await hashPassword(randomBytes(32).toString("base64url"));
  const id = await tx(async (db) => {
    const { rows } = await db.query<{ user_id: string }>(
      `INSERT INTO public.users (business_id, email, full_name, password_hash, role, master_id) VALUES ($1, $2, $3, $4, $5, $6) RETURNING user_id`,
      [businessId, email, input.full_name.trim(), unusable, input.role, masterId],
    );
    await db.query(`INSERT INTO public.password_resets (token_hash, user_id, expires_at) VALUES ($1, $2, now() + make_interval(mins => $3))`, [
      sha256(token),
      rows[0].user_id,
      INVITE_MINUTES,
    ]);
    return rows[0].user_id;
  });

  const member = await memberOf(businessId, id);
  await audit("INSERT", id, null, { email: member.email, full_name: member.full_name, role: member.role, master_id: member.master_id }, actor.id);
  // The owner gets the link too: if the email is late, lands in spam or the mail
  // provider refuses it, they can send it themselves (a messenger is fine).
  const link = `${config.APP_URL}/app#reset=${token}`;
  let error: string | null = null;
  await mailer
    .send(
      buttonMail({
        to: email,
        subject: `You are invited to ${businessName} on VoroniX`,
        greeting: `Hi ${member.full_name.split(" ")[0]},`,
        lines: [`${actor.full_name} added you to ${businessName} on VoroniX as ${member.role}. Set your password with the button below to sign in. The link works once, for three days.`],
        button: "Set my password",
        url: link,
        footer: "If you did not expect this email, ignore it.",
      }),
    )
    .catch((err) => {
      error = (err as Error).message;
      logger.error({ err }, "team invite email failed");
    });
  // Without Brevo, SMTP or Resend the mailer only keeps the letter in the dev outbox.
  const emailed = !error && config.MAIL_ENABLED;
  return { ...member, invite: { emailed, link, error } };
}

export async function changeRole(businessId: string, actorId: string, id: string, input: { role: AssignableRole; master_id?: string | null }): Promise<Member> {
  if (id === actorId) throw new HttpError(400, "You cannot change your own role. Ask another owner.", "own_role");
  const before = await memberOf(businessId, id);
  const masterId = await checkMasterLink(input.role, input.master_id);
  await pool.query(`UPDATE public.users SET role = $3, master_id = $4 WHERE business_id = $1 AND user_id = $2`, [businessId, id, input.role, masterId]);
  // The person stays signed in: every request reads the role afresh, and their open
  // CRM page reloads with the new menu when it hears this event.
  bus.publish({ type: "account", user_id: id });
  const after = await memberOf(businessId, id);
  await audit("UPDATE", id, { role: before.role, master_id: before.master_id }, { role: after.role, master_id: after.master_id }, actorId);
  return after;
}

export async function removeMember(businessId: string, actorId: string, id: string): Promise<void> {
  if (id === actorId) throw new HttpError(400, "You cannot remove yourself.", "own_account");
  const before = await memberOf(businessId, id);
  await pool.query(`DELETE FROM public.users WHERE business_id = $1 AND user_id = $2`, [businessId, id]);
  bus.publish({ type: "account", user_id: id });
  await audit("DELETE", id, { email: before.email, full_name: before.full_name, role: before.role }, null, actorId);
}
