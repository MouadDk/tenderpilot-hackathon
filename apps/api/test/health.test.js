import assert from "node:assert/strict";
import test from "node:test";
import { buildApp } from "../src/app.js";

test("GET /health returns API liveness", async (context) => {
  const app = buildApp({ logger: false });
  context.after(() => app.close());
  const response = await app.inject({
    method: "GET",
    url: "/health",
  });

  assert.equal(response.statusCode, 200);
  const payload = JSON.parse(response.payload);
  assert.equal(payload.status, "ok");
  assert.equal(payload.service, "tenderpilot-api");
  assert.ok(payload.timestamp);
});
