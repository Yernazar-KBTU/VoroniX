// Who may do what. Pure data and functions (no Express, no database), so it is easy to test.
// This file is the one place for the rules: the role x action matrix below,
// and which page of the web app needs which action. Routes only name an
// action; the web app gets the same lists from /auth/me and builds its menu.

export type Role = "owner" | "admin" | "accountant" | "master" | "staff";

const ALL_PERMISSIONS = [
  "clients:read",
  "clients:write",
  "clients:delete", // remove a client card (written to the audit log)
  "clients:own:note", // a master adds a note to the client of his own visit
  "appointments:read", // all visits
  "appointments:own", // only the visits of the master's own barber card
  "appointments:write",
  "visits:own:status", // a master marks his own visit: client arrived, done, no-show
  "payments:read",
  "payments:pay", // mark paid, take a full payment
  "payments:refund",
  "knowledge:read",
  "knowledge:write",
  "reports:read", // analytics page: no-shows, AI speed, revenue of the month
  "revenue:read", // money of the whole business: revenue KPIs and the CSV report
  "import:manage",
  "catalog:write", // services, staff and their working hours
  "team:read", // every staff card (a master sees only his own)
  "settings:read", // the whole business profile (a master gets only name and labels)
  "settings:manage", // business setup: name, hours, AI engine, prepayment rule
  "integrations:manage",
  "sql:console",
  "users:manage",
  "audit:read",
  "dashboard:owner",
  "dashboard:admin",
  "dashboard:master",
] as const;

export type Permission = (typeof ALL_PERMISSIONS)[number];

const FRONT_DESK: readonly Permission[] = [
  "clients:read",
  "clients:write",
  "appointments:read",
  "appointments:write",
  "payments:read",
  "payments:pay",
  "knowledge:read",
  "knowledge:write",
  "import:manage",
  "catalog:write",
  "team:read",
  "settings:read",
  "dashboard:admin",
];

/** The matrix: role -> actions. Everything not listed is refused (403). */
export const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  owner: ALL_PERMISSIONS,
  admin: FRONT_DESK,
  // 'staff' is the old role from before RBAC: it keeps the front-desk rights.
  staff: FRONT_DESK,
  accountant: ["payments:read", "payments:refund", "reports:read", "revenue:read", "team:read"],
  master: ["appointments:own", "visits:own:status", "clients:own:note", "dashboard:master"],
};

/** Pages of the web app and the actions that open them (any one is enough). */
export const PAGE_ACCESS: Record<string, readonly Permission[]> = {
  dashboard: ["dashboard:owner", "dashboard:admin", "dashboard:master"],
  inbox: ["clients:read"],
  pipeline: ["clients:read"],
  calendar: ["appointments:read", "appointments:own"],
  clients: ["clients:read"],
  services: ["catalog:write"],
  staff: ["catalog:write"],
  payments: ["payments:read"],
  knowledge: ["knowledge:read"],
  analytics: ["reports:read"],
  database: ["sql:console"],
  integrations: ["integrations:manage"],
  team: ["users:manage"],
  business: ["settings:manage"],
};

export function can(role: string | undefined, permission: Permission): boolean {
  if (!role) return false;
  const list = (ROLE_PERMISSIONS as Record<string, readonly Permission[] | undefined>)[role];
  return list ? list.includes(permission) : false;
}

export function permissionsOf(role: string | undefined): Permission[] {
  return ALL_PERMISSIONS.filter((p) => can(role, p));
}

export function pagesOf(role: string | undefined): string[] {
  return Object.entries(PAGE_ACCESS)
    .filter(([, need]) => need.some((p) => can(role, p)))
    .map(([page]) => page);
}

/** Which start panel a role lands on: the first dashboard it may open. */
export function dashboardOf(role: string | undefined): "owner" | "admin" | "master" | null {
  for (const d of ["owner", "admin", "master"] as const) if (can(role, `dashboard:${d}`)) return d;
  return null;
}

/** A master sees only the visits of his own barber card; everybody else sees all rows. */
export function ownRowsOnly<T>(user: { role?: string; master_id?: string | null } | undefined, rows: T[]): T[] {
  if (user?.role !== "master") return rows;
  return rows.filter((r) => (r as { master_id?: string }).master_id === user.master_id);
}

/** Rows of staff cards: everything with team:read, otherwise only the user's own card (or nothing). */
export function ownCardOnly<T>(user: { role?: string; master_id?: string | null } | undefined, rows: T[], cardOf: (row: T) => string): T[] {
  if (!user || can(user.role, "team:read")) return rows;
  return user.master_id ? rows.filter((r) => cardOf(r) === user.master_id) : [];
}

/** Who may touch a row that belongs to a master's card: 'all' rights, the owner of the card, or nobody. */
export function rowAccess(
  user: { role?: string; master_id?: string | null } | undefined,
  rowMasterId: string,
  allRight: Permission,
  ownRight: Permission,
): "all" | "own" | "denied" {
  if (!user) return "all"; // sign-in turned off (test setup)
  if (can(user.role, allRight)) return "all";
  if (can(user.role, ownRight) && user.master_id && user.master_id === rowMasterId) return "own";
  return "denied";
}
