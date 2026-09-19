import { findActivePipelineRun } from "@tenderpilot/database";

export const INTERRUPTED_RUN_MESSAGE = "Étape interrompue : le worker s'est arrêté avant la fin. Relancez l'étape.";

/**
 * A step run by the Orchestrator lives inside the Orchestrator's job, not in the agent's
 * own queue. Only a step whose own run is still running is alive while the analysis goes
 * on: a finished step shows its results even if later steps are still running.
 */
export async function liveQueueStatus(queueStatus, tenderId, pool, run) {
  if (queueStatus) return queueStatus;
  if (run?.status !== "running") return null;
  const pipeline = await findActivePipelineRun(tenderId, pool);
  return pipeline && ["queued", "running"].includes(pipeline.status) ? "running" : null;
}

/**
 * A run stored as "running" while its queue job is neither active nor waiting was
 * interrupted (worker restart or crash). It is reported as failed so the interface
 * never shows an endless "running" state and the user can start the step again.
 */
export function effectiveRun(run, queueStatus) {
  if (!run || run.status !== "running" || queueStatus) return run;
  return { ...run, status: "failed", errorMessage: run.errorMessage ?? INTERRUPTED_RUN_MESSAGE };
}

const PLACEHOLDER = /\[À COMPLÉTER\s*:?\s*([^\]]*)\]/gi;

/** Lists the "[À COMPLÉTER : …]" markers still present in a section text. */
export function placeholdersIn(content) {
  return [...new Set([...String(content || "").matchAll(PLACEHOLDER)]
    .map((found) => found[1].trim() || "Élément à compléter"))];
}
