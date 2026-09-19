import assert from "node:assert/strict";
import test from "node:test";
import { MemorySaver } from "@langchain/langgraph";
import { createOrchestratorGraph, initialPipelineSteps, runOrchestration } from "../src/index.js";

function fakeSteps({ decision = "go", failWrite = 0 } = {}) {
  const calls = [];
  let writeFailures = failWrite;
  const step = (key, extra = {}) => async (state) => {
    calls.push(key);
    return { status: "done", message: `${key} ok`, ...extra, confirmed: state.confirmedByHuman };
  };
  return {
    calls,
    steps: {
      ingest: step("ingest"),
      extract: step("extract"),
      qualify: step("qualify", { decision, blockers: decision === "no_go" ? ["ISO 45001"] : [] }),
      write: async (state) => {
        calls.push("write");
        if (writeFailures-- > 0) throw new Error("Writer indisponible");
        return { status: "done", message: state.confirmedByHuman ? "forced" : "normal" };
      },
      compliance: step("compliance"),
    },
  };
}

function progressLog() {
  const events = [];
  return { events, progress: async (key, patch) => { events.push(`${key}:${patch.status}`); return 1; } };
}

const fastRetry = { maxAttempts: 2, initialInterval: 5 };

test("the plan has six steps, all pending at start", () => {
  assert.deepEqual(initialPipelineSteps().map((step) => `${step.key}:${step.status}`), [
    "ingest:pending", "extract:pending", "qualify:pending", "decision:pending", "write:pending", "compliance:pending",
  ]);
});

test("a Go tender runs every agent in order and completes", async () => {
  const { calls, steps } = fakeSteps();
  const { events, progress } = progressLog();
  const graph = createOrchestratorGraph({ steps, progress, checkpointer: new MemorySaver(), retry: fastRetry });
  const outcome = await runOrchestration(graph, { threadId: "go", tenderId: "t" });
  assert.equal(outcome.status, "completed");
  assert.deepEqual(calls, ["ingest", "extract", "qualify", "write", "compliance"]);
  assert.ok(events.includes("decision:done"));
});

test("a No-Go tender pauses for a human, then continues when confirmed", async () => {
  const { calls, steps } = fakeSteps({ decision: "no_go" });
  const { events, progress } = progressLog();
  const graph = createOrchestratorGraph({ steps, progress, checkpointer: new MemorySaver(), retry: fastRetry });
  const paused = await runOrchestration(graph, { threadId: "nogo", tenderId: "t" });
  assert.equal(paused.status, "waiting_human");
  assert.match(paused.question.question, /NO-GO/);
  assert.deepEqual(paused.question.blockers, ["ISO 45001"]);
  assert.deepEqual(calls, ["ingest", "extract", "qualify"]);
  assert.ok(events.includes("decision:waiting"));

  const resumed = await runOrchestration(graph, { threadId: "nogo", resume: { action: "continue" } });
  assert.equal(resumed.status, "completed");
  assert.deepEqual(calls, ["ingest", "extract", "qualify", "write", "compliance"]);
});

test("a No-Go tender stops when the human decides to stop", async () => {
  const { calls, steps } = fakeSteps({ decision: "no_go" });
  const graph = createOrchestratorGraph({ steps, checkpointer: new MemorySaver(), retry: fastRetry });
  await runOrchestration(graph, { threadId: "stop", tenderId: "t" });
  const stopped = await runOrchestration(graph, { threadId: "stop", resume: { action: "stop" } });
  assert.equal(stopped.status, "stopped");
  assert.ok(!calls.includes("write"));
});

test("a failing agent is relaunched automatically by the retry policy", async () => {
  const { calls, steps } = fakeSteps({ failWrite: 1 });
  const { events, progress } = progressLog();
  const graph = createOrchestratorGraph({ steps, progress, checkpointer: new MemorySaver(), retry: fastRetry });
  const outcome = await runOrchestration(graph, { threadId: "retry", tenderId: "t" });
  assert.equal(outcome.status, "completed");
  assert.equal(calls.filter((key) => key === "write").length, 2);
  assert.ok(events.includes("write:failed"));
});

test("after repeated failures the run stops, then resumes from the failed step only", async () => {
  const { calls, steps } = fakeSteps({ failWrite: 2 });
  const graph = createOrchestratorGraph({ steps, checkpointer: new MemorySaver(), retry: fastRetry });
  await assert.rejects(runOrchestration(graph, { threadId: "down", tenderId: "t" }), /Writer indisponible/);
  assert.deepEqual(calls, ["ingest", "extract", "qualify", "write", "write"]);
  const outcome = await runOrchestration(graph, { threadId: "down" });
  assert.equal(outcome.status, "completed");
  assert.deepEqual(calls.slice(5), ["write", "compliance"]);
});
