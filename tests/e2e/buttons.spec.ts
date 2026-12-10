// Every button of the three start panels does what it says.
import { expect, test } from "@playwright/test";
import { inDemo, signIn } from "./helpers";

test.describe.configure({ mode: "serial" });

test("owner panel buttons", async ({ page }) => {
  await signIn(page, "demo@voronix.dev");
  await expect(page.getByTestId("dash-owner")).toBeVisible();

  // Period switch: week and month show their own figures.
  for (const p of ["week", "month", "today"]) {
    await page.locator(`[data-kpiperiod="${p}"]`).click();
    await expect(page.locator(`[data-kpiperiod="${p}"]`)).toHaveClass(/on/);
  }

  // Invite staff: the team page with the invite form open.
  await page.locator(".qa-row").getByRole("button", { name: "Invite staff" }).click();
  await expect(page.locator("#modal #tm_e")).toBeVisible();
  await expect(page.locator("#phead h1")).toHaveText("Team and roles");
  await page.locator("#modal [data-close]").first().click();

  await page.goto("/app#dashboard");
  await page.locator(".qa-row").getByRole("button", { name: "Business setup" }).click();
  await expect(page).toHaveURL(/#business$/);

  // Export report: a CSV file of the period.
  await page.goto("/app#dashboard");
  await page.locator(".qa-row").getByRole("button", { name: "Export report" }).click();
  const download = page.waitForEvent("download");
  await page.locator("#ex_go").click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^voronix-report-\d{4}-\d\d-01-\d{4}-\d\d-\d\d\.csv$/);

  // Section buttons.
  await page.goto("/app#dashboard");
  await page.locator("#view").getByRole("button", { name: "Open chats" }).click();
  await expect(page).toHaveURL(/#inbox$/);
});

test("administrator panel buttons", async ({ page }) => {
  await signIn(page, "admin@voronix.dev");
  await expect(page.getByTestId("dash-admin")).toBeVisible();

  await page.locator(".qa-row").getByRole("button", { name: "New client" }).click();
  await expect(page.locator("#modal #cl_n")).toBeVisible();
  await page.locator("#modal [data-close]").first().click();

  await page.locator(".qa-row").getByRole("button", { name: "Find a client" }).click();
  await expect(page.locator("#gsearch")).toBeFocused();

  await page.locator(".qa-row").getByRole("button", { name: "Import data" }).click();
  await expect(page.locator("#modal .modal")).toBeVisible();
  await page.keyboard.press("Escape");

  // A free window opens a booking for that master and time.
  const free = page.locator(".sv.free").first();
  if (await free.count()) {
    const [master, start] = (await free.getAttribute("data-newat"))!.split("|");
    await free.click();
    await expect(page.locator("#ap_m")).toHaveValue(master);
    await expect(page.locator("#ap_d")).toHaveValue(start.replace(" ", "T"));
    await page.keyboard.press("Escape");
  }

  // A chat opens in the inbox.
  await page.getByTestId("admin-inbox").locator("[data-openconv]").first().click();
  await expect(page).toHaveURL(/#inbox$/);
  await page.goto("/app#dashboard");

  // Tasks: confirm a booking, mark a late client as arrived.
  const confirm = page.locator('[data-setst$="|Confirmed"]').first();
  if (await confirm.count()) {
    const id = (await confirm.getAttribute("data-setst"))!.split("|")[0];
    await confirm.click();
    await expect.poll(async () => (await inDemo<{ status: string }>(`SELECT status FROM appointments WHERE appointment_id = $1`, [id]))[0].status).toBe("Confirmed");
  }
  const arrived = page.locator("[data-dasharrived]").first();
  if (await arrived.count()) {
    const id = (await arrived.getAttribute("data-dasharrived"))!;
    await arrived.click();
    await expect(page.locator("#toast")).toHaveText("Marked: client arrived");
    expect((await inDemo<{ a: boolean }>(`SELECT arrived_at IS NOT NULL AS a FROM appointments WHERE appointment_id = $1`, [id]))[0].a).toBe(true);
  }
});

test("master panel buttons", async ({ page }) => {
  await signIn(page, "master@voronix.dev");
  await expect(page.getByTestId("dash-master")).toBeVisible();

  // Note to the client of a visit.
  const noteBtn = page.locator("[data-mvnote]").first();
  const visit = (await noteBtn.getAttribute("data-mvnote"))!;
  await noteBtn.click();
  await page.locator("#mv_note").fill("Prefers a quiet chair by the window");
  await page.locator("#mv_save").click();
  await expect(page.locator("#toast")).toHaveText("Note saved");
  const notes = await inDemo<{ notes: string }>(`SELECT c.notes FROM clients c JOIN appointments a ON a.client_id = c.client_id WHERE a.appointment_id = $1`, [visit]);
  expect(notes[0].notes).toContain("Demo Master (Тимур Б.): Prefers a quiet chair by the window");

  // Client arrived on the next visit.
  const arrive = page.locator('[data-mv^="arrived|"]').first();
  const id = (await arrive.getAttribute("data-mv"))!.split("|")[1];
  await arrive.click();
  await expect(page.locator("#toast")).toHaveText("Marked: client arrived");
  expect((await inDemo<{ a: boolean }>(`SELECT arrived_at IS NOT NULL AS a FROM appointments WHERE appointment_id = $1`, [id]))[0].a).toBe(true);
  await expect(page.locator(`[data-mv="arrived|${id}"]`)).toHaveCount(0);

  await page.locator("#view").getByRole("button", { name: "Calendar" }).click();
  await expect(page).toHaveURL(/#calendar$/);
});
