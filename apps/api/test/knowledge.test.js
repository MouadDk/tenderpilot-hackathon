import assert from "node:assert/strict";
import test from "node:test";
import { buildApp } from "../src/app.js";

function createKnowledgeService() {
  return {
    async status() { return { totalChunks: 43, sources: [] }; },
    async index() { return { totalChunks: 43, embeddedChunks: 0, reusedChunks: 43 }; },
    async search({ query, limit, sourceTypes }) {
      return {
        query,
        matches: [{ sourceType: sourceTypes[0] ?? "profile", sourceId: "SOURCE-1", similarity: 0.88 }].slice(0, limit),
      };
    },
  };
}

test("GET company knowledge status reports indexed chunks", async (context) => {
  const app = buildApp({ logger: false, knowledgeService: createKnowledgeService() });
  context.after(() => app.close());
  const response = await app.inject({ method: "GET", url: "/company/knowledge/status" });
  assert.equal(response.statusCode, 200);
  assert.equal(JSON.parse(response.payload).totalChunks, 43);
});

test("POST company knowledge search returns attributable matches", async (context) => {
  const app = buildApp({ logger: false, knowledgeService: createKnowledgeService() });
  context.after(() => app.close());
  const response = await app.inject({
    method: "POST",
    url: "/company/knowledge/search",
    payload: { query: "attestation CNSS valide", limit: 5, sourceTypes: ["document"] },
  });
  assert.equal(response.statusCode, 200);
  const payload = JSON.parse(response.payload);
  assert.equal(payload.matches[0].sourceType, "document");
  assert.equal(payload.matches[0].sourceId, "SOURCE-1");
});

test("knowledge search rejects unsupported filters", async (context) => {
  const app = buildApp({ logger: false, knowledgeService: createKnowledgeService() });
  context.after(() => app.close());
  const response = await app.inject({
    method: "POST",
    url: "/company/knowledge/search",
    payload: { query: "test", sourceTypes: ["unknown"] },
  });
  assert.equal(response.statusCode, 400);
});
