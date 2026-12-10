// The role x action matrix and the page list the web app builds its menu from.
import { describe, expect, it } from "vitest";
import { PAGE_ACCESS, can, dashboardOf, ownCardOnly, pagesOf, permissionsOf, rowAccess } from "../../src/auth/rbac-policy.js";
import { freeWindows } from "../../src/routes/dashboard.routes.js";

describe("role x action matrix", () => {
  it("each role lands on its own start panel", () => {
    expect(dashboardOf("owner")).toBe("owner");
    expect(dashboardOf("admin")).toBe("admin");
    expect(dashboardOf("staff")).toBe("admin");
    expect(dashboardOf("master")).toBe("master");
    expect(dashboardOf("accountant")).toBe(null);
    expect(dashboardOf("hacker")).toBe(null);
  });

  it("only the owner sees business money, settings, roles and the audit log among the panel roles", () => {
    for (const p of ["revenue:read", "settings:manage", "users:manage", "audit:read", "clients:delete"] as const) {
      expect(can("owner", p)).toBe(true);
      expect(can("admin", p)).toBe(false);
      expect(can("master", p)).toBe(false);
    }
  });

  it("the administrator runs the day but has no reports", () => {
    for (const p of ["clients:read", "clients:write", "appointments:read", "appointments:write", "import:manage", "dashboard:admin", "team:read", "settings:read"] as const)
      expect(can("admin", p)).toBe(true);
    expect(can("admin", "reports:read")).toBe(false);
    expect(can("admin", "dashboard:owner")).toBe(false);
  });

  it("the master has only his own visits and their clients' notes", () => {
    expect(permissionsOf("master").sort()).toEqual(["appointments:own", "clients:own:note", "dashboard:master", "visits:own:status"]);
  });

  it("pages follow the matrix", () => {
    expect(pagesOf("owner")).toEqual(Object.keys(PAGE_ACCESS));
    expect(pagesOf("master")).toEqual(["dashboard", "calendar"]);
    expect(pagesOf("admin")).toEqual(["dashboard", "inbox", "pipeline", "calendar", "clients", "services", "staff", "payments", "knowledge"]);
    expect(pagesOf("accountant")).toEqual(["payments", "analytics"]);
    expect(pagesOf(undefined)).toEqual([]);
  });

  it("a row of a master's card: all rights, his own, or nothing", () => {
    const master = { role: "master", master_id: "MS-01" };
    expect(rowAccess(master, "MS-01", "appointments:write", "visits:own:status")).toBe("own");
    expect(rowAccess(master, "MS-02", "appointments:write", "visits:own:status")).toBe("denied");
    expect(rowAccess({ role: "master", master_id: null }, "MS-01", "appointments:write", "visits:own:status")).toBe("denied");
    expect(rowAccess({ role: "admin" }, "MS-02", "appointments:write", "visits:own:status")).toBe("all");
    expect(rowAccess({ role: "accountant" }, "MS-02", "appointments:write", "visits:own:status")).toBe("denied");
  });

  it("staff cards: the team for the front desk, one card for a master", () => {
    const rows = [{ id: "MS-01" }, { id: "MS-02" }];
    expect(ownCardOnly({ role: "admin" }, rows, (r) => r.id)).toEqual(rows);
    expect(ownCardOnly({ role: "master", master_id: "MS-02" }, rows, (r) => r.id)).toEqual([{ id: "MS-02" }]);
    expect(ownCardOnly({ role: "master", master_id: null }, rows, (r) => r.id)).toEqual([]);
  });
});

describe("free windows in a master's day", () => {
  it("finds gaps of 30 minutes or more from now on", () => {
    const visits = [
      { start: "10:00", end: "11:00" },
      { start: "11:15", end: "12:00" },
      { start: "14:00", end: "15:30" },
    ];
    expect(freeWindows("10:00", "18:00", visits, 9 * 60)).toEqual([
      { from: "12:00", to: "14:00", minutes: 120 },
      { from: "15:30", to: "18:00", minutes: 150 },
    ]);
  });

  it("starts at the next quarter hour after now and ignores the past", () => {
    expect(freeWindows("10:00", "18:00", [{ start: "16:00", end: "17:00" }], 13 * 60 + 7)).toEqual([
      { from: "13:15", to: "16:00", minutes: 165 },
      { from: "17:00", to: "18:00", minutes: 60 },
    ]);
    expect(freeWindows("10:00", "18:00", [], 18 * 60)).toEqual([]);
  });
});
