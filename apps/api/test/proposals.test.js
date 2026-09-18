import assert from "node:assert/strict";
import test from "node:test";
import { buildApp } from "../src/app.js";

const tenderId = "11111111-1111-4111-8111-111111111111";
const sectionId = "44444444-4444-4444-8444-444444444444";

function createService(overrides = {}) {
  const calls = [];
  return {
    calls,
    async generate(id, options) {
      calls.push(["generate", id, options]);
      return { tenderId: id, jobId: `write-proposal-${id}`, status: "queued", alreadyQueued: false };
    },
    async result(id) {
      return { tenderId: id, queueStatus: null, run: null, proposal: { id: "p" }, sections: [{ id: sectionId }], revisions: [] };
    },
    async editSection(id, body) {
      calls.push(["edit", id, body]);
      return { id, content: body.content, lastEditedBy: "human", status: "needs_review" };
    },
    async approveSection(id) {
      return { id, status: "approved" };
    },
    async reopenSection(id) {
      return { id, status: "needs_review" };
    },
    async regenerateSection(id, body) {
      calls.push(["regenerate", id, body]);
      return { sectionId: id, status: "queued", alreadyQueued: false };
    },
    ...overrides,
  };
}

test("POST proposal queues the Writer and forwards the explicit force flag", async (context) => {
  const service = createService();
  const app = buildApp({ logger: false, proposalService: service });
  context.after(() => app.close());
  const response = await app.inject({ method: "POST", url: `/tenders/${tenderId}/proposal`, payload: { force: true } });
  assert.equal(response.statusCode, 202);
  assert.deepEqual(service.calls[0], ["generate", tenderId, { force: true }]);
});

test("POST proposal returns the service conflict for a non-Go tender", async (context) => {
  const service = createService({
    async generate() {
      throw Object.assign(new Error("The latest decision is no_go"), { statusCode: 409 });
    },
  });
  const app = buildApp({ logger: false, proposalService: service });
  context.after(() => app.close());
  const response = await app.inject({ method: "POST", url: `/tenders/${tenderId}/proposal` });
  assert.equal(response.statusCode, 409);
});

test("PATCH section stores a human edit and rejects empty content", async (context) => {
  const service = createService();
  const app = buildApp({ logger: false, proposalService: service });
  context.after(() => app.close());
  const empty = await app.inject({ method: "PATCH", url: `/proposal-sections/${sectionId}`, payload: { content: "  " } });
  assert.equal(empty.statusCode, 400);
  const saved = await app.inject({
    method: "PATCH",
    url: `/proposal-sections/${sectionId}`,
    payload: { content: "Texte corrigé", instruction: "Ton plus formel" },
  });
  assert.equal(saved.statusCode, 200);
  assert.equal(saved.json().lastEditedBy, "human");
  assert.deepEqual(service.calls[0], ["edit", sectionId, { content: "Texte corrigé", instruction: "Ton plus formel" }]);
});

test("section approve and regenerate routes validate identifiers", async (context) => {
  const service = createService();
  const app = buildApp({ logger: false, proposalService: service });
  context.after(() => app.close());
  const invalid = await app.inject({ method: "POST", url: "/proposal-sections/not-a-uuid/approve" });
  assert.equal(invalid.statusCode, 400);
  const approved = await app.inject({ method: "POST", url: `/proposal-sections/${sectionId}/approve` });
  assert.equal(approved.json().status, "approved");
  const regenerated = await app.inject({
    method: "POST",
    url: `/proposal-sections/${sectionId}/regenerate`,
    payload: { instruction: "Détailler la recette" },
  });
  assert.equal(regenerated.statusCode, 202);
  assert.deepEqual(service.calls[0], ["regenerate", sectionId, { instruction: "Détailler la recette" }]);
});
