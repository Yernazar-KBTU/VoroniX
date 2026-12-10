// End-to-end tests of the start panels in a real browser: the API with the
// demo barbershop (npm run db:seed) on its own database, the built web app.
// Run: npm run test:e2e (needs PostgreSQL; E2E_DATABASE_URL picks the database,
// which is wiped and seeded first).
import { defineConfig, devices } from "@playwright/test";

const PORT = Number(process.env.E2E_PORT ?? 3100);
const DATABASE_URL = process.env.E2E_DATABASE_URL ?? "postgresql://crm:crm@localhost:5432/crm_e2e";
process.env.E2E_DATABASE_URL = DATABASE_URL;

export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: false,
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: process.env.CI ? [["list"], ["html", { open: "never", outputFolder: "reports/e2e" }]] : "list",
  use: {
    baseURL: `http://localhost:${PORT}`,
    timezoneId: "Asia/Almaty",
    locale: "en-US",
    trace: "retain-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: "npm run db:reset && npm run db:seed && npx tsx apps/api/src/server.ts",
    url: `http://localhost:${PORT}/api/health`,
    timeout: 120_000,
    reuseExistingServer: false,
    env: {
      DATABASE_URL,
      PORT: String(PORT),
      APP_URL: `http://localhost:${PORT}`,
      NODE_ENV: "development",
      AUTH_REQUIRED: "true",
      AI_ENGINE: "offline",
      LOG_LEVEL: "warn",
      INTEGRATION_ENCRYPTION_KEY: "e2e-only-key-0123456789abcdef0123456789abcdef",
    },
  },
});
