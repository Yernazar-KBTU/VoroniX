// One run per role: sign in, the role's own start panel opens, and the main
// action of that role works end to end (owner changes a role, administrator
// books a visit, master finishes a visit). Pages of other roles show "No access".
import { expect, test } from "@playwright/test";
import { inDemo, signIn } from "./helpers";

test.describe.configure({ mode: "serial" });

test("owner: sees the whole business and changes a role", async ({ page }) => {
  await signIn(page, "demo@voronix.dev");
  const panel = page.getByTestId("dash-owner");
  await expect(panel).toBeVisible();
  for (const id of ["kpi-revenue", "kpi-bookings", "kpi-clients", "kpi-check", "kpi-noshow", "revenue-chart", "audit-log"]) await expect(page.getByTestId(id)).toBeVisible();
  // The period switch changes the figures in place.
  await page.locator('[data-kpiperiod="month"]').click();
  await expect(page.locator('[data-kpiperiod="month"]')).toHaveClass(/on/);

  // Quick action "Change a role": the accountant becomes an administrator.
  await page.getByRole("button", { name: "Change a role" }).click();
  await expect(page.locator("#phead h1")).toHaveText("Team and roles");
  const accountant = await inDemo<{ user_id: string }>(`SELECT user_id FROM public.users WHERE email = 'accountant@voronix.dev'`);
  await page.locator(`[data-teamrole="${accountant[0].user_id}"]`).selectOption("admin");
  await expect(page.locator("#toast")).toHaveText("Role changed");
  const after = await inDemo<{ role: string }>(`SELECT role FROM public.users WHERE email = 'accountant@voronix.dev'`);
  expect(after[0].role).toBe("admin");

  // The change is in the audit log on the panel, with who did it.
  await page.locator('[data-go="dashboard"]').first().click();
  await expect(page.getByTestId("audit-log")).toContainText("Role changed");
  await expect(page.getByTestId("audit-log")).toContainText("Demo Owner");
});

test("administrator: runs the day, books a visit, has no business setup", async ({ page }) => {
  await signIn(page, "admin@voronix.dev");
  await expect(page.getByTestId("dash-admin")).toBeVisible();
  await expect(page.getByTestId("admin-schedule")).toBeVisible();
  await expect(page.getByTestId("admin-inbox")).toContainText("Waiting for a person");
  await expect(page.getByTestId("admin-tasks")).toBeVisible();
  await expect(page.getByTestId("kpi-revenue")).toHaveCount(0);

  // New booking from the quick actions, a month ahead on a quiet Tuesday.
  const d = new Date();
  d.setDate(d.getDate() + 35);
  while (d.getDay() !== 2) d.setDate(d.getDate() + 1);
  const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  await page.locator(".qa-row").getByRole("button", { name: "New booking" }).click();
  await page.locator("#ap_c").selectOption("CL-0002");
  await page.locator("#ap_s").selectOption("HC-01");
  await page.locator("#ap_m").selectOption("MS-02");
  await page.locator("#ap_d").fill(`${day}T11:00`);
  await page.locator("[data-saveappt]").click();
  await expect(page.locator("#toast")).toContainText(/Booked AP-\d+/);
  const rows = await inDemo(`SELECT status, source FROM appointments WHERE client_id = 'CL-0002' AND master_id = 'MS-02' AND start_at = $1::timestamp`, [`${day} 11:00`]);
  expect(rows).toEqual([{ status: "Booked", source: "Admin" }]);

  // Business setup by link: a clear "No access" screen, and the server says 403.
  await page.goto("/app#business");
  await expect(page.getByTestId("no-access")).toBeVisible();
  expect((await page.request.get("/api/settings")).status()).toBe(200);
  expect((await page.request.put("/api/settings", { data: { name: "x", prepay_percent: 0, prepay_min_price: 0 } })).status()).toBe(403);
  expect((await page.request.get("/api/dashboard/owner")).status()).toBe(403);
});

test("master: only own clients, finishes a visit", async ({ page }) => {
  // A visit of the demo master (MS-01) that has started and is still open, today.
  const now = await inDemo<{ m: number }>(`SELECT (EXTRACT(HOUR FROM localtimestamp) * 60 + EXTRACT(MINUTE FROM localtimestamp))::int AS m`);
  let visit = "";
  for (let start = now[0].m - 35; start >= 0 && !visit; start -= 15) {
    const at = `${String(Math.floor(start / 60)).padStart(2, "0")}:${String(start % 60).padStart(2, "0")}`;
    try {
      const r = await inDemo<{ id: string }>(
        `INSERT INTO appointments (client_id, master_id, service_code, start_at, end_at, status, source)
         VALUES ('CL-0004', 'MS-01', 'BD-04', current_date + $1::time, current_date + $1::time + interval '30 minutes', 'Confirmed', 'Admin')
         RETURNING appointment_id AS id`,
        [at],
      );
      visit = r[0].id;
    } catch {
      /* that time is taken: try earlier */
    }
  }
  test.skip(!visit, "the day has just begun: no time before now to place a started visit");

  await signIn(page, "master@voronix.dev");
  await expect(page.getByTestId("dash-master")).toBeVisible();
  await expect(page.getByTestId("master-next")).toBeVisible();
  await page.locator(`[data-mv="complete|${visit}"]`).click();
  await expect(page.locator("#toast")).toHaveText("Visit finished");
  const rows = await inDemo<{ status: string }>(`SELECT status FROM appointments WHERE appointment_id = $1`, [visit]);
  expect(rows[0].status).toBe("Completed");

  // Other people's data: hidden in the menu, "No access" by link, 403 from the server.
  await expect(page.locator('#rail [data-go="team"]')).toHaveCount(0);
  await page.goto("/app#clients");
  await expect(page.getByTestId("no-access")).toBeVisible();
  const foreign = await inDemo<{ id: string }>(`SELECT appointment_id AS id FROM appointments WHERE master_id <> 'MS-01' ORDER BY start_at DESC LIMIT 1`);
  expect((await page.request.post(`/api/master/visits/${foreign[0].id}/complete`)).status()).toBe(403);
  expect((await page.request.get("/api/team")).status()).toBe(403);
  expect((await page.request.get("/api/clients")).status()).toBe(403);
});
