// Screenshots of each start panel on a computer and a phone, for the pull
// request and the docs. Only with SCREENSHOTS=1 (npm run screenshots:dashboards).
import { expect, test } from "@playwright/test";
import { signIn } from "./helpers";

const OUT = "docs/screenshots/dashboards";
const SIZES = { desktop: { width: 1440, height: 900 }, phone: { width: 390, height: 844 } } as const;
const ROLES = [
  ["owner", "demo@voronix.dev", "dash-owner"],
  ["admin", "admin@voronix.dev", "dash-admin"],
  ["master", "master@voronix.dev", "dash-master"],
] as const;

test.skip(!process.env.SCREENSHOTS, "set SCREENSHOTS=1 to take the screenshots");

for (const [role, email, testId] of ROLES)
  for (const [size, viewport] of Object.entries(SIZES))
    test(`${role} on ${size}`, async ({ browser }) => {
      const ctx = await browser.newContext({ viewport, deviceScaleFactor: 2, timezoneId: "Asia/Almaty", locale: "ru-RU", isMobile: size === "phone", hasTouch: size === "phone" });
      const page = await ctx.newPage();
      await page.addInitScript((lang) => localStorage.setItem("voronix-language", lang), process.env.SCREENSHOT_LANG ?? "ru");
      await signIn(page, email);
      await expect(page.getByTestId(testId)).toBeVisible();
      await page.waitForTimeout(600);
      await page.screenshot({ path: `${OUT}/${role}-${size}.png`, fullPage: true });
      await ctx.close();
    });

test("no access screen on a phone", async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: SIZES.phone, deviceScaleFactor: 2, timezoneId: "Asia/Almaty", isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  await page.addInitScript((lang) => localStorage.setItem("voronix-language", lang), process.env.SCREENSHOT_LANG ?? "ru");
  await signIn(page, "master@voronix.dev");
  await page.goto("/app#team");
  await expect(page.getByTestId("no-access")).toBeVisible();
  await page.screenshot({ path: `${OUT}/no-access-phone.png` });
  await ctx.close();
});
