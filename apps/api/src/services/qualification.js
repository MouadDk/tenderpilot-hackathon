import {
  findLatestQualification,
  findLatestQualificationRun,
  findTenderById,
  findTenderInsights,
  listRequirements,
} from "@tenderpilot/database";
import { effectiveRun, liveQueueStatus } from "./run-state.js";

function httpError(statusCode, message) {
  return Object.assign(new Error(message), { statusCode });
}

export function createQualificationService({ pool, queue }) {
  return {
    async qualify(tenderId) {
      const tender = await findTenderById(tenderId, pool);
      if (!tender) throw httpError(404, "Tender not found");
      const requirements = await listRequirements(tenderId, pool);
      if (!requirements.length) throw httpError(409, "Extract the tender requirements before qualification");
      const jobId = `qualify-tender-${tenderId}`;
      const existing = await queue.getJob(jobId);
      if (existing) {
        const state = await existing.getState();
        if (["active", "waiting", "delayed", "prioritized"].includes(state)) {
          return { tenderId, jobId, status: state === "active" ? "running" : "queued", alreadyQueued: true };
        }
        await existing.remove();
      }
      await queue.add("qualify-tender", { tenderId }, {
        jobId,
        attempts: 2,
        backoff: { type: "exponential", delay: 3000 },
      });
      return { tenderId, jobId, status: "queued", alreadyQueued: false };
    },

    async result(tenderId) {
      const tender = await findTenderById(tenderId, pool);
      if (!tender) throw httpError(404, "Tender not found");
      const jobId = `qualify-tender-${tenderId}`;
      const [requirements, qualification, run, job, insights] = await Promise.all([
        listRequirements(tenderId, pool),
        findLatestQualification(tenderId, pool),
        findLatestQualificationRun(tenderId, pool),
        queue.getJob(jobId),
        findTenderInsights(tenderId, pool),
      ]);
      let queueStatus = null;
      if (job) {
        const state = await job.getState();
        if (["waiting", "delayed", "prioritized"].includes(state)) queueStatus = "queued";
        if (state === "active") queueStatus = "running";
      }
      queueStatus = await liveQueueStatus(queueStatus, tenderId, pool, run);
      return { tenderId, queueStatus, run: effectiveRun(run, queueStatus), qualification, requirements, insights };
    },
  };
}
