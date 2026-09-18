import assert from "node:assert/strict";
import test from "node:test";
import { buildApp } from "../src/app.js";

const tenderId = "11111111-1111-4111-8111-111111111111";
const qualification = {
  id: "22222222-2222-4222-8222-222222222222",
  tenderId,
  decision: "no_go",
  score: 62,
  summary: "Une exigence éliminatoire est bloquante.",
  blockerRequirementIds: ["33333333-3333-4333-8333-333333333333"],
  warnings: [],
  assumptions: [],
  evidenceMatches: [],
};

const service = {
  async qualify(id) {
    return { tenderId: id, jobId: `qualify-tender-${id}`, status: "queued", alreadyQueued: false };
  },
  async result(id) {
    return { tenderId: id, queueStatus: null, run: { status: "completed" }, qualification, requirements: [] };
  },
};

test("POST qualification queues the Qualifier agent", async (context) => {
  const app = buildApp({ logger: false, qualificationService: service });
  context.after(() => app.close());
  const response = await app.inject({ method: "POST", url: `/tenders/${tenderId}/qualify` });
  assert.equal(response.statusCode, 202);
  assert.equal(response.json().status, "queued");
});

test("GET qualification returns decision and blockers", async (context) => {
  const app = buildApp({ logger: false, qualificationService: service });
  context.after(() => app.close());
  const response = await app.inject({ method: "GET", url: `/tenders/${tenderId}/qualification` });
  assert.equal(response.statusCode, 200);
  assert.equal(response.json().qualification.decision, "no_go");
  assert.equal(response.json().qualification.blockerRequirementIds.length, 1);
});
