import { expect, type Page } from "@playwright/test";
import pg from "pg";

export const PASSWORD = "demo-password";

/** Signs in through the real form and waits for the CRM. */
export async function signIn(page: Page, email: string) {
  await page.goto("/app#signin");
  await page.locator("#a_email").fill(email);
  await page.locator("#a_pw").fill(PASSWORD);
  await page.locator("button.auth-go").click();
  await expect(page.locator("#app")).toBeVisible();
}

/** A query against the demo business's own schema (to prepare data and check results). */
export async function inDemo<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
  const db = new pg.Client({ connectionString: process.env.E2E_DATABASE_URL });
  await db.connect();
  try {
    const { rows } = await db.query<{ schema: string }>(`SELECT business_schema AS schema FROM public.businesses b JOIN public.users u ON u.business_id = b.business_id WHERE u.email = 'demo@voronix.dev'`);
    const tz = await db.query<{ tz: string }>(`SELECT timezone AS tz FROM public.businesses b JOIN public.users u ON u.business_id = b.business_id WHERE u.email = 'demo@voronix.dev'`);
    await db.query(`SELECT set_config('search_path', $1, false), set_config('timezone', $2, false)`, [`"${rows[0].schema}", public`, tz.rows[0].tz]);
    return (await db.query(sql, params)).rows as T[];
  } finally {
    await db.end();
  }
}
