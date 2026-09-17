import assert from "node:assert/strict";
import test from "node:test";
import { calculateSha256 } from "../src/index.js";

test("calculateSha256 produces valid 64-character hex hash", () => {
  const hash = calculateSha256(Buffer.from("tenderpilot-test"));
  assert.equal(typeof hash, "string");
  assert.equal(hash.length, 64);
  assert.match(hash, /^[a-f0-9]{64}$/);
});
