import { Annotation, Command, END, START, StateGraph, interrupt } from "@langchain/langgraph";
import { describeFailure } from "./failures.js";

/** The plan of an analysis, in execution order. */
export const PIPELINE_STEPS = [
  { key: "ingest", label: "Lecture du PDF (OCR)" },
  { key: "extract", label: "Extractor" },
  { key: "qualify", label: "Qualifier" },
  { key: "decision", label: "Décision Go / No-Go" },
  { key: "write", label: "Writer" },
  { key: "compliance", label: "Compliance" },
];

export function initialPipelineSteps() {
  return PIPELINE_STEPS.map((step) => ({ ...step, status: "pending", attempts: 0 }));
}

const OrchestratorState = Annotation.Root({
  tenderId: Annotation(),
  fresh: Annotation({ reducer: (_left, right) => right, default: () => false }),
  decision: Annotation({ reducer: (_left, right) => right, default: () => null }),
  blockers: Annotation({ reducer: (_left, right) => right, default: () => [] }),
  stopped: Annotation({ reducer: (_left, right) => right, default: () => false }),
  confirmedByHuman: Annotation({ reducer: (_left, right) => right, default: () => false }),
});

/**
 * The Orchestrator: plans the analysis, relaunches failing agents (retry policy),
 * checkpoints its state after every step, and escalates to a human when the
 * decision is not Go. `steps` does the work; `progress` reports it.
 */
export function createOrchestratorGraph({ steps, progress = async () => {}, checkpointer, retry = { maxAttempts: 2, initialInterval: 3000 } }) {
  // A broken document or a refused key fails the same way twice: only transient failures are retried.
  const retryPolicy = {
    maxAttempts: retry.maxAttempts,
    initialInterval: retry.initialInterval,
    retryOn: (error) => !describeFailure(error).permanent,
  };

  function agentNode(key, run) {
    return async (state) => {
      const attempt = await progress(key, { status: "running", startedAt: new Date().toISOString() }, { countAttempt: true });
      try {
        const result = await run(state);
        await progress(key, {
          status: result.status === "skipped" ? "skipped" : "done",
          message: result.message,
          completedAt: new Date().toISOString(),
        });
        return result.state ?? {};
      } catch (error) {
        const failure = describeFailure(error);
        await progress(key, { status: "failed", message: failure.message.slice(0, 300), permanent: failure.permanent, attempt });
        throw error;
      }
    };
  }

  return new StateGraph(OrchestratorState)
    .addNode("ingest", agentNode("ingest", (state) => steps.ingest(state)), { retryPolicy })
    .addNode("extract", agentNode("extract", (state) => steps.extract(state)), { retryPolicy })
    .addNode("qualify", agentNode("qualify", async (state) => {
      const result = await steps.qualify(state);
      return { ...result, state: { decision: result.decision, blockers: result.blockers ?? [] } };
    }), { retryPolicy })
    .addNode("go_decision", async (state) => {
      if (state.decision === "go") {
        await progress("decision", { status: "done", message: "GO : le mémoire peut être rédigé.", completedAt: new Date().toISOString() });
        return {};
      }
      const question = {
        step: "decision",
        decision: state.decision,
        blockers: state.blockers,
        question: state.decision === "no_go"
          ? "La décision est NO-GO. Voulez-vous quand même rédiger un mémoire technique ?"
          : "Des critères éliminatoires restent à vérifier. Voulez-vous poursuivre la rédaction ?",
      };
      await progress("decision", { status: "waiting", message: question.question });
      const answer = interrupt(question);
      if (answer?.action === "stop") {
        await progress("decision", { status: "done", message: "Arrêt décidé par l'utilisateur.", completedAt: new Date().toISOString() });
        return { stopped: true };
      }
      await progress("decision", { status: "done", message: "Poursuite confirmée par l'utilisateur.", completedAt: new Date().toISOString() });
      return { confirmedByHuman: true };
    })
    .addNode("write", agentNode("write", (state) => steps.write(state)), { retryPolicy })
    .addNode("compliance", agentNode("compliance", (state) => steps.compliance(state)), { retryPolicy })
    .addEdge(START, "ingest")
    .addEdge("ingest", "extract")
    .addEdge("extract", "qualify")
    .addEdge("qualify", "go_decision")
    .addConditionalEdges("go_decision", (state) => (state.stopped ? "stop" : "continue"), { stop: END, continue: "write" })
    .addEdge("write", "compliance")
    .addEdge("compliance", END)
    .compile({ checkpointer });
}

/**
 * Runs or resumes one orchestration thread and reports how it ended:
 * waiting for a human, completed, or stopped. Errors propagate to the caller.
 */
export async function runOrchestration(graph, { threadId, tenderId, fresh = false, resume }) {
  const config = { configurable: { thread_id: threadId } };
  const existing = await graph.getState(config);
  const input = resume !== undefined
    ? new Command({ resume })
    : existing?.next?.length ? null : { tenderId, fresh };
  const result = await graph.invoke(input, config);
  const pending = result.__interrupt__?.[0]?.value;
  if (pending) return { status: "waiting_human", question: pending };
  return { status: result.stopped ? "stopped" : "completed", decision: result.decision };
}
