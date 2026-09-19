import assert from "node:assert/strict";
import test from "node:test";
import { MemorySaver } from "@langchain/langgraph";
import { cachedLlmCall, createOrchestratorGraph, extractTenderRequirements, initialPipelineSteps, runOrchestration, userFailure } from "../src/index.js";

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

test("a permanent failure (unreadable document) is not retried and says why", async () => {
  const { calls, steps } = fakeSteps();
  steps.extract = async () => {
    calls.push("extract");
    throw userFailure("Les 3 pages sont illisibles.");
  };
  const patches = [];
  const graph = createOrchestratorGraph({
    steps,
    progress: async (key, patch) => { patches.push({ key, ...patch }); return 1; },
    checkpointer: new MemorySaver(),
    retry: fastRetry,
  });
  await assert.rejects(runOrchestration(graph, { threadId: "unreadable", tenderId: "t" }), /illisibles/);
  assert.equal(calls.filter((key) => key === "extract").length, 1);
  const failed = patches.find((patch) => patch.status === "failed");
  assert.equal(failed.permanent, true);
  assert.equal(failed.message, "Les 3 pages sont illisibles.");
});

test("after a resume, each extraction batch still reads its own pages", async () => {
  // The model echoes one requirement per page it receives; it is down for the first two calls.
  let calls = 0;
  const modelClient = {
    model: "fake",
    async extract({ pages }) {
      calls += 1;
      if (calls <= 2) throw Object.assign(new Error("Connection error."), { name: "APIConnectionError" });
      return {
        model: "fake",
        output: {
          warnings: [],
          requirements: pages.map((page) => ({
            statement: `Exigence de la page ${page.pageNumber}`,
            category: "technical",
            severity: "mandatory",
            sourcePage: page.pageNumber,
            sourceExcerpt: page.text,
            confidence: 0.9,
            reviewNote: null,
          })),
        },
      };
    },
  };
  const pages = [1, 2, 3, 4, 5, 6, 7].map((pageNumber) => ({ pageNumber, text: `Le titulaire doit respecter la clause numéro ${pageNumber}.` }));
  let extracted = [];
  const { steps } = fakeSteps();
  steps.extract = async () => {
    const result = await extractTenderRequirements({ tenderId: "00000000-0000-4000-8000-000000000001", pages, modelClient });
    extracted = result.requirements.map((item) => item.sourcePage);
    return { status: "done", message: "ok" };
  };
  const graph = createOrchestratorGraph({ steps, checkpointer: new MemorySaver(), retry: fastRetry });
  await assert.rejects(runOrchestration(graph, { threadId: "resume-batches", tenderId: "t" }), /Connection error/);
  const outcome = await runOrchestration(graph, { threadId: "resume-batches" });
  assert.equal(outcome.status, "completed");
  assert.deepEqual(extracted, [1, 2, 3, 4, 5, 6, 7]);
});

test("the LLM cache answers an identical call without calling the model again", async () => {
  const store = new Map();
  const cache = { async get(key) { return store.get(key) ?? null; }, async set(key, value) { store.set(key, value); } };
  let calls = 0;
  const compute = async () => { calls += 1; return { output: "réponse" }; };
  assert.deepEqual(await cachedLlmCall(cache, ["extractor", "v1", "gpt", "page 1"], compute), { output: "réponse" });
  assert.deepEqual(await cachedLlmCall(cache, ["extractor", "v1", "gpt", "page 1"], compute), { output: "réponse" });
  assert.equal(calls, 1);
  await cachedLlmCall(cache, ["extractor", "v2", "gpt", "page 1"], compute);
  assert.equal(calls, 2, "a new prompt version misses the cache");
  const broken = { async get() { throw new Error("Redis down"); }, async set() { throw new Error("Redis down"); } };
  assert.deepEqual(await cachedLlmCall(broken, ["x"], compute), { output: "réponse" });
  assert.deepEqual(await cachedLlmCall(null, ["x"], compute), { output: "réponse" });
});
