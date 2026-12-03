// Admin panel: the people of this business and their roles. Owner only
// (permission users:manage, checked in app.ts for the whole /api/team area).
import { Router, type Request } from "express";
import { z } from "zod";
import { ASSIGNABLE_ROLES, addMember, changeRole, listMembers, removeMember } from "../auth/team.js";
import { HttpError } from "../lib/errors.js";

export const teamRouter = Router();

const RoleBody = z.object({
  role: z.enum(ASSIGNABLE_ROLES),
  master_id: z.string().trim().max(20).nullish(),
});
const NewMemberBody = RoleBody.extend({
  email: z.string().trim().email().max(254),
  full_name: z.string().trim().min(1).max(80),
});
const MemberId = z.string().uuid();

/** The team belongs to the signed-in person's business; there is no team without a sign-in. */
function who(req: Request) {
  if (!req.user || !req.business) throw new HttpError(401, "Please sign in.", "unauthorized");
  return { user: req.user, business: req.business };
}

teamRouter.get("/team", async (req, res) => {
  const { user, business } = who(req);
  res.json({ me: user.id, roles: ASSIGNABLE_ROLES, members: await listMembers(business.id) });
});

teamRouter.post("/team", async (req, res) => {
  const { user, business } = who(req);
  const body = NewMemberBody.parse(req.body);
  res.status(201).json(await addMember(business.id, user, business.name, body));
});

teamRouter.patch("/team/:id", async (req, res) => {
  const { user, business } = who(req);
  res.json(await changeRole(business.id, user.id, MemberId.parse(req.params.id), RoleBody.parse(req.body)));
});

teamRouter.delete("/team/:id", async (req, res) => {
  const { user, business } = who(req);
  await removeMember(business.id, user.id, MemberId.parse(req.params.id));
  res.status(204).end();
});
