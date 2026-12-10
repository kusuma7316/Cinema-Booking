import { defineConfig, devices } from "@playwright/test";

// The tests talk to the same PostgreSQL and Mailpit as the app (DATABASE_URL etc. come from .env).
try {
  process.loadEnvFile(".env");
} catch {
  // CI provides the variables directly.
}
// Tests always send email to Mailpit, even when .env points SMTP_URL at Resend: they create dozens of fake
// @example.test accounts (real sends would bounce and hurt the sender's reputation) and read links from Mailpit.
// The test server inherits this, and Next.js never overrides a variable that is already set.
process.env.SMTP_URL = process.env.E2E_SMTP_URL ?? "smtp://localhost:1025";

const port = 3123;
const baseURL = process.env.E2E_BASE_URL ?? `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: "tests/e2e",
  // One worker: every test shares the seeded database and its seats, so running them in parallel would race.
  workers: 1,
  fullyParallel: false,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [["list"], ["html", { open: "never" }]],
  globalSetup: "./tests/e2e/global-setup.ts",
  globalTeardown: "./tests/e2e/global-teardown.ts",
  use: { ...devices["Desktop Chrome"], baseURL, trace: "retain-on-failure", screenshot: "only-on-failure" },
  // Tests run against a production build. Set E2E_BASE_URL to test a server you started yourself.
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : { command: `npm run build && npx next start -p ${port}`, url: `${baseURL}/productions`, reuseExistingServer: !process.env.CI, timeout: 300_000 },
});
