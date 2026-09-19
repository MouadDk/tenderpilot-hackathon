import assert from "node:assert/strict";
import test from "node:test";
import { buildApp } from "../src/app.js";
import { effectivePipelineRun, INTERRUPTED_PIPELINE_MESSAGE } from "../src/services/pipeline.js";

const tenderId = "11111111-1111-4111-8111-111111111111";
const runId = "66666666-6666-4666-8666-666666666666";

test("a running analysis without a live job is reported as interrupted and resumable", () => {
  const interrupted = effectivePipelineRun({ id: runId, status: "running" }, null);
  assert.equal(interrupted.status, "failed");
  assert.equal(interrupted.interrupted, true);
  assert.equal(interrupted.errorMessage, INTERRUPTED_PIPELINE_MESSAGE);
  assert.equal(effectivePipelineRun({ status: "running" }, "running").status, "running");
  assert.equal(effectivePipelineRun({ status: "waiting_human" }, null).status, "waiting_human");
});

function service() {
  const calls = [];
  return {
    calls,
    async start(id, options) { calls.push(["start", id, options]); return { run: { id: runId, status: "queued" }, alreadyActive: false }; },
    async result(id) { return { tenderId: id, run: { id: runId, status: "waiting_human" } }; },
    async answer(id, body) { calls.push(["answer", id, body]); return { run: { id, status: "queued" } }; },
    async retry(id) { calls.push(["retry", id]); return { run: { id, status: "queued" } }; },
  };
}

test("pipeline routes start, answer and retry an orchestrated analysis", async (context) => {
  const fake = service();
  const app = buildApp({ logger: false, pipelineService: fake });
  context.after(() => app.close());
  assert.equal((await app.inject({ method: "POST", url: `/tenders/${tenderId}/pipeline`, payload: { fresh: true } })).statusCode, 202);
  assert.equal((await app.inject({ method: "GET", url: `/tenders/${tenderId}/pipeline` })).json().run.status, "waiting_human");
  assert.equal((await app.inject({ method: "POST", url: `/pipeline-runs/${runId}/answer`, payload: { action: "continue" } })).statusCode, 202);
  assert.equal((await app.inject({ method: "POST", url: `/pipeline-runs/${runId}/retry` })).statusCode, 202);
  assert.deepEqual(fake.calls, [
    ["start", tenderId, { fresh: true }],
    ["answer", runId, { action: "continue" }],
    ["retry", runId],
  ]);
});

test("a live job with no worker connected is reported as waiting for the worker", () => {
  const offline = effectivePipelineRun({ id: runId, status: "running" }, "running", { workersOnline: 0 });
  assert.equal(offline.status, "running");
  assert.equal(offline.workerOffline, true);
  assert.equal(effectivePipelineRun({ status: "running" }, "running", { workersOnline: 1 }).workerOffline, undefined);
  assert.equal(effectivePipelineRun({ status: "running" }, "running").workerOffline, undefined);
});
