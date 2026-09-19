import { randomUUID } from "node:crypto";
import {
  correctTenderPageText,
  findLatestLlmRun,
  findTenderById,
  listRequirements,
  listTenderPages,
} from "@tenderpilot/database";
import { effectiveRun, liveQueueStatus } from "./run-state.js";

function httpError(statusCode, message) {
  return Object.assign(new Error(message), { statusCode });
}

export function createAnalysisService({ pool, queue }) {
  const service = {
    async analyze(tenderId) {
      const tender = await findTenderById(tenderId, pool);
      if (!tender) throw httpError(404, "Tender not found");
      if (!["ready", "needs_review"].includes(tender.status)) {
        throw httpError(409, `Tender cannot be analyzed while its status is ${tender.status}`);
      }

      const pages = await listTenderPages(tenderId, pool);
      if (!pages.length) throw httpError(409, "Tender has no extracted pages to analyze");

      const jobId = `extract-requirements-${tenderId}`;
      const existing = await queue.getJob(jobId);
      if (existing) {
        const state = await existing.getState();
        if (["active", "waiting", "delayed", "prioritized"].includes(state)) {
          return { tenderId, jobId, status: "queued", alreadyQueued: true };
        }
        await existing.remove();
      }

      await queue.add(
        "extract-requirements",
        { tenderId },
        {
          jobId,
          attempts: 2,
          backoff: { type: "exponential", delay: 2000 },
        },
      );
      return { tenderId, jobId, status: "queued", alreadyQueued: false };
    },

    async result(tenderId) {
      const tender = await findTenderById(tenderId, pool);
      if (!tender) throw httpError(404, "Tender not found");
      const jobId = `extract-requirements-${tenderId}`;
      const [requirements, run, job] = await Promise.all([
        listRequirements(tenderId, pool),
        findLatestLlmRun(tenderId, "extractor", pool),
        queue.getJob(jobId),
      ]);
      let queueStatus = null;
      if (job) {
        const jobState = await job.getState();
        if (["waiting", "delayed", "prioritized"].includes(jobState)) queueStatus = "queued";
        if (jobState === "active") queueStatus = "running";
      }
      queueStatus = await liveQueueStatus(queueStatus, tenderId, pool, run);
      return { tenderId, queueStatus, run: effectiveRun(run, queueStatus), requirements };
    },

    async correctPage({ tenderId, pageNumber, text, reason }) {
      const tender = await findTenderById(tenderId, pool);
      if (!tender) throw httpError(404, "Tender not found");
      const page = await correctTenderPageText(
        {
          id: randomUUID(),
          tenderId,
          pageNumber,
          correctedText: text,
          reason,
        },
        pool,
      );
      if (!page) throw httpError(404, "Tender page not found");
      const analysis = await service.analyze(tenderId);
      return { page, analysis };
    },
  };
  return service;
}
