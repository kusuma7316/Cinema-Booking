// Run: node scripts/check-london-time.mjs
import assert from "node:assert/strict";
import { londonToUtc } from "../src/lib/format.ts";

assert.equal(londonToUtc("2026-01-15T19:30")?.toISOString(), "2026-01-15T19:30:00.000Z"); // GMT
assert.equal(londonToUtc("2026-07-01T19:30")?.toISOString(), "2026-07-01T18:30:00.000Z"); // BST
assert.equal(londonToUtc("2026-03-29T12:00")?.toISOString(), "2026-03-29T11:00:00.000Z"); // day clocks go forward
assert.equal(londonToUtc("2026-10-25T12:00")?.toISOString(), "2026-10-25T12:00:00.000Z"); // day clocks go back
assert.equal(londonToUtc("not a date"), null);
console.log("london time ok");
