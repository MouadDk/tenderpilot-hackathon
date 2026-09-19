import assert from "node:assert/strict";
import test from "node:test";
import { buildApp } from "../src/app.js";
import { evaluateApprovalGate } from "../src/services/compliance-gate.js";

const tenderId = "11111111-1111-4111-8111-111111111111";
const findingId = "55555555-5555-4555-8555-555555555555";
const approvedSection = { status: "approved", updatedAt: "2026-09-19T10:00:00.000Z" };
const run = { status: "completed", completedAt: "2026-09-19T11:00:00.000Z" };

test("the gate refuses validation with every reason", () => {
  const gate = evaluateApprovalGate({
    sections: [approvedSection, { status: "needs_review", updatedAt: "2026-09-19T12:00:00.000Z" }],
    findings: [{ status: "open", severity: "blocker" }, { status: "resolved", severity: "error" }, { status: "open", severity: "warning" }],
    run,
  });
  assert.equal(gate.canApprove, false);
  assert.equal(gate.openBlocking, 1);
  assert.equal(gate.reasons.length, 3);
  assert.match(gate.reasons.join(" "), /non validées|changé depuis|bloquant/);
});

test("the gate accepts an approved, reviewed proposal with only warnings left", () => {
  const gate = evaluateApprovalGate({
    sections: [approvedSection],
    findings: [{ status: "open", severity: "warning" }, { status: "accepted_risk", severity: "blocker" }],
    run,
  });
  assert.deepEqual(gate, { canApprove: true, reasons: [], openBlocking: 0 });
});

test("the gate requires a successful compliance review", () => {
  assert.equal(evaluateApprovalGate({ sections: [approvedSection], findings: [], run: null }).canApprove, false);
  assert.equal(evaluateApprovalGate({ sections: [approvedSection], findings: [], run: { status: "failed" } }).canApprove, false);
});

function service(overrides = {}) {
  const calls = [];
  return {
    calls,
    async run(id) { calls.push(["run", id]); return { tenderId: id, status: "queued", alreadyQueued: false }; },
    async result(id) { return { tenderId: id, findings: [], gate: { canApprove: false, reasons: ["x"] } }; },
    async updateFinding(id, body) { calls.push(["update", id, body]); return { id, status: body.status }; },
    async approveProposal() {
      throw Object.assign(new Error("Validation refusée : 1 point(s) bloquant(s)."), { statusCode: 409, reasons: ["1 point(s) bloquant(s)."] });
    },
    ...overrides,
  };
}

test("compliance routes queue a review and update a finding", async (context) => {
  const fake = service();
  const app = buildApp({ logger: false, complianceService: fake });
  context.after(() => app.close());
  const queued = await app.inject({ method: "POST", url: `/tenders/${tenderId}/compliance` });
  assert.equal(queued.statusCode, 202);
  const updated = await app.inject({
    method: "PATCH",
    url: `/compliance-findings/${findingId}`,
    payload: { status: "accepted_risk", note: "Attestation renouvelée le 20/09" },
  });
  assert.equal(updated.json().status, "accepted_risk");
  assert.deepEqual(fake.calls[1], ["update", findingId, { status: "accepted_risk", note: "Attestation renouvelée le 20/09" }]);
});

test("a refused validation returns 409 with its reasons", async (context) => {
  const app = buildApp({ logger: false, complianceService: service() });
  context.after(() => app.close());
  const response = await app.inject({ method: "POST", url: `/tenders/${tenderId}/proposal/approve` });
  assert.equal(response.statusCode, 409);
  assert.deepEqual(response.json().reasons, ["1 point(s) bloquant(s)."]);
});
