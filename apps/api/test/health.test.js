import assert from "node:assert/strict";
import test from "node:test";
import { buildApp } from "../src/app.js";

test("GET /health returns infrastructure readiness", async (context) => {
  const app = buildApp({
    logger: false,
    healthChecks: { postgres: async () => {}, redis: async () => {}, ocr: async () => {} },
  });
  context.after(() => app.close());
  const response = await app.inject({
    method: "GET",
    url: "/health",
  });

  assert.equal(response.statusCode, 200);
  const payload = JSON.parse(response.payload);
  assert.equal(payload.status, "ok");
  assert.equal(payload.service, "tenderpilot-api");
  assert.deepEqual(payload.services, { api: "ok", postgres: "ok", redis: "ok", ocr: "ok" });
  assert.ok(payload.timestamp);
});

test("GET /health reports a failed dependency", async (context) => {
  const app = buildApp({
    logger: false,
    healthChecks: {
      postgres: async () => { throw new Error("offline"); },
      redis: async () => {},
      ocr: async () => {},
    },
  });
  context.after(() => app.close());
  const response = await app.inject({ method: "GET", url: "/health" });
  assert.equal(response.statusCode, 503);
  assert.equal(JSON.parse(response.payload).services.postgres, "error");
});

test("GET /health has safe defaults for local app tests", async (context) => {
  const app = buildApp({ logger: false });
  context.after(() => app.close());
  const response = await app.inject({ method: "GET", url: "/health" });
  assert.equal(response.statusCode, 200);
  assert.deepEqual(JSON.parse(response.payload).services, {
    api: "ok",
    postgres: "ok",
    redis: "ok",
    ocr: "ok",
  });
});

test("GET /health names the empty AI variables without failing the health check", async (context) => {
  const app = buildApp({ logger: false, aiConfiguration: () => ["LLM_API_KEY", "AZURE_OPENAI_API_KEY"] });
  context.after(() => app.close());
  const response = await app.inject({ method: "GET", url: "/health" });
  assert.equal(response.statusCode, 200);
  assert.deepEqual(JSON.parse(response.payload).ai, { status: "missing", missing: ["LLM_API_KEY", "AZURE_OPENAI_API_KEY"] });
});
