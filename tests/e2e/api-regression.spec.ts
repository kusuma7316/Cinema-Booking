import { spawnSync } from "node:child_process";

import { expect, test } from "@playwright/test";

// The API suite (concurrency, payments, refunds, auth, PDFs, lockouts) runs against the same server,
// so one command covers browser and API behaviour.
test("API regression suite (scripts/test-reservations.mjs)", async ({ baseURL }) => {
  test.setTimeout(300_000);
  const run = spawnSync(process.execPath, ["scripts/test-reservations.mjs", baseURL!], { encoding: "utf8", env: process.env });
  await test.info().attach("output", { body: `${run.stdout}\n${run.stderr}`, contentType: "text/plain" });
  expect(run.stdout, run.stderr).toContain("All reservation checks passed");
  expect(run.status).toBe(0);
});
