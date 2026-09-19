import { randomUUID } from "node:crypto";
import { initialPipelineSteps } from "@tenderpilot/agents";
import {
  createPipelineRun,
  findActivePipelineRun,
  findLatestPipelineRun,
  findPipelineRun,
  findTenderById,
  updatePipelineRun,
} from "@tenderpilot/database";
import { enqueueOnce, httpError, jobState } from "./queue-jobs.js";

export const INTERRUPTED_PIPELINE_MESSAGE = "L'analyse a été interrompue (redémarrage du worker). Cliquez sur « Reprendre » : elle repartira de la dernière étape terminée.";

const jobIdOf = (runId) => `pipeline-${runId}`;

/**
 * A run marked running/queued without a live job was interrupted; report it as resumable.
 * A live job with no worker connected is waiting for the worker: it resumes on its own
 * when the worker restarts, so the interface must not pretend it is still progressing.
 */
export function effectivePipelineRun(run, queueStatus, { workersOnline = null } = {}) {
  if (!run || !["queued", "running"].includes(run.status)) return run;
  if (!queueStatus) return { ...run, status: "failed", interrupted: true, errorMessage: run.errorMessage ?? INTERRUPTED_PIPELINE_MESSAGE };
  return workersOnline === 0 ? { ...run, workerOffline: true } : run;
}

export function createPipelineService({ pool, queue }) {
  async function withQueueState(run) {
    if (!run) return { run: null, queueStatus: null };
    const queueStatus = await jobState(queue, jobIdOf(run.id));
    const workersOnline = queueStatus ? await queue.getWorkers().then((workers) => workers.length).catch(() => null) : null;
    return { run: effectivePipelineRun(run, queueStatus, { workersOnline }), queueStatus };
  }

  async function requireRun(runId) {
    const run = await findPipelineRun(runId, pool);
    if (!run) throw httpError(404, "Pipeline run not found");
    return run;
  }

  return {
    async start(tenderId, { fresh = false } = {}) {
      const tender = await findTenderById(tenderId, pool);
      if (!tender) throw httpError(404, "Tender not found");
      const active = await findActivePipelineRun(tenderId, pool);
      if (active) {
        const current = await withQueueState(active);
        if (current.run.status !== "failed") return { ...current, alreadyActive: true };
      }
      const run = await createPipelineRun({ id: randomUUID(), tenderId, steps: initialPipelineSteps(), options: { fresh } }, pool);
      await enqueueOnce(queue, "run-pipeline", { pipelineRunId: run.id }, jobIdOf(run.id));
      return { ...(await withQueueState(run)), alreadyActive: false };
    },

    async result(tenderId) {
      const tender = await findTenderById(tenderId, pool);
      if (!tender) throw httpError(404, "Tender not found");
      return { tenderId, ...(await withQueueState(await findLatestPipelineRun(tenderId, pool))) };
    },

    async answer(runId, { action }) {
      if (!["continue", "stop"].includes(action)) throw httpError(400, "Action must be continue or stop");
      const run = await requireRun(runId);
      if (run.status !== "waiting_human") throw httpError(409, "This analysis is not waiting for a decision");
      await updatePipelineRun(run.id, { status: "queued" }, pool);
      await enqueueOnce(queue, "run-pipeline", { pipelineRunId: run.id, resume: { action } }, jobIdOf(run.id));
      return withQueueState(await findPipelineRun(run.id, pool));
    },

    async retry(runId) {
      const run = await requireRun(runId);
      const current = await withQueueState(run);
      if (current.run.status !== "failed") throw httpError(409, "Only a failed or interrupted analysis can be resumed");
      await updatePipelineRun(run.id, { status: "queued", errorMessage: null }, pool);
      await enqueueOnce(queue, "run-pipeline", { pipelineRunId: run.id }, jobIdOf(run.id));
      return withQueueState(await findPipelineRun(run.id, pool));
    },
  };
}
