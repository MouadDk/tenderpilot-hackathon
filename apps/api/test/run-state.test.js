import assert from "node:assert/strict";
import test from "node:test";
import { effectiveRun, INTERRUPTED_RUN_MESSAGE, liveQueueStatus, placeholdersIn } from "../src/services/run-state.js";

test("a running run without an active or queued job is reported as interrupted", () => {
  const run = { id: "r", status: "running" };
  assert.deepEqual(effectiveRun(run, null), { id: "r", status: "failed", errorMessage: INTERRUPTED_RUN_MESSAGE });
  assert.equal(effectiveRun(run, "running").status, "running");
  assert.equal(effectiveRun(run, "queued").status, "running");
  assert.equal(effectiveRun({ status: "completed" }, null).status, "completed");
  assert.equal(effectiveRun(null, null), null);
});

test("remaining to-complete markers are read from a human-edited text", () => {
  assert.deepEqual(
    placeholdersIn("Équipe complète.\n\n[À COMPLÉTER : 1 ingénieur de développement] et [À COMPLÉTER : 1 ingénieur de développement] puis [À COMPLÉTER]"),
    ["1 ingénieur de développement", "Élément à compléter"],
  );
  assert.deepEqual(placeholdersIn("Texte finalisé par l'équipe."), []);
});

function poolWithPipeline(status) {
  const now = new Date();
  return { async query() { return { rows: status ? [{ id: "p", tender_id: "t", status, created_at: now, updated_at: now }] : [] }; } };
}

test("a step run by the Orchestrator is alive while the analysis runs", async () => {
  const running = { id: "r", status: "running" };
  assert.equal(await liveQueueStatus(null, "t", poolWithPipeline("running"), running), "running");
  assert.equal(await liveQueueStatus(null, "t", poolWithPipeline("queued"), running), "running");
  assert.equal(await liveQueueStatus(null, "t", poolWithPipeline("waiting_human"), running), null);
  assert.equal(await liveQueueStatus(null, "t", poolWithPipeline(null), running), null);
  assert.equal(await liveQueueStatus("queued", "t", poolWithPipeline(null), running), "queued");
  assert.equal(effectiveRun(running, await liveQueueStatus(null, "t", poolWithPipeline("running"), running)).status, "running");
});

test("a finished step shows its results while later steps of the analysis still run", async () => {
  const finished = { id: "r", status: "completed" };
  assert.equal(await liveQueueStatus(null, "t", poolWithPipeline("running"), finished), null);
});
