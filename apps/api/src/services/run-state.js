export const INTERRUPTED_RUN_MESSAGE = "Interrupted: the worker stopped before finishing. Start the step again.";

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
