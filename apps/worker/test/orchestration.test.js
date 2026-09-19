import assert from "node:assert/strict";
import test from "node:test";
import { ingestionTimeoutFor } from "../src/orchestration.js";

test("the reading time limit grows with the number of pages", () => {
  assert.equal(ingestionTimeoutFor(7), 10 * 60_000);
  assert.equal(ingestionTimeoutFor(80), 80 * 45_000);
  assert.ok(ingestionTimeoutFor(80) > 20 * 60_000, "an 80-page scan needs more than 20 minutes");
  assert.equal(ingestionTimeoutFor(0), 10 * 60_000);
  assert.equal(ingestionTimeoutFor(undefined), 10 * 60_000);
});
