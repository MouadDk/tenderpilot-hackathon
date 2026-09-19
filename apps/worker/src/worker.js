import { fileURLToPath } from "node:url";
import { UnrecoverableError, Worker } from "bullmq";
import IORedis from "ioredis";
import { getPool } from "@tenderpilot/database";
import { createAgentSteps } from "./steps.js";
import { createCheckpointer, createOrchestrationSteps, processPipelineJob } from "./orchestration.js";

export const EXTRACTION_QUEUE = "tender-extraction";
export const ANALYSIS_QUEUE = "tender-analysis";
export const QUALIFICATION_QUEUE = "tender-qualification";
export const WRITER_QUEUE = "proposal-writer";
export const COMPLIANCE_QUEUE = "proposal-compliance";
export const ORCHESTRATOR_QUEUE = "tender-orchestrator";

function listen(worker, label) {
  worker.on("completed", (job, result) => console.log(`${label} job ${job.id} completed`, result));
  worker.on("failed", (job, error) => console.error(`${label} job ${job?.id ?? "unknown"} failed`, error.message));
  return worker;
}

export async function startWorker() {
  const redisUrl = process.env.REDIS_URL || "redis://localhost:6379";
  const connection = new IORedis(redisUrl, { maxRetriesPerRequest: null });
  const pool = getPool();
  const workspaceRoot = fileURLToPath(new URL("../../../", import.meta.url));
  // Separate client for the OCR cache: queue connections must never time out, cache reads should.
  const cacheRedis = new IORedis(redisUrl, { maxRetriesPerRequest: 1 });
  cacheRedis.on("error", () => {});
  const agentSteps = createAgentSteps({ pool, workspaceRoot, redis: cacheRedis });
  const checkpointer = await createCheckpointer(pool);
  const orchestrationSteps = createOrchestrationSteps({ pool, agentSteps, workspaceRoot });

  const workers = [
    // A broken PDF is not read a second time: the queue retry only helps transient failures.
    listen(new Worker(EXTRACTION_QUEUE, (job) => agentSteps.extractPages(job.data.tenderId).catch((error) => {
      throw error.permanent ? new UnrecoverableError(error.userMessage) : error;
    }), { connection, concurrency: 2 }), "Extraction"),
    listen(new Worker(ANALYSIS_QUEUE, (job) => agentSteps.extractRequirements(job.data.tenderId), { connection, concurrency: 1 }), "Analysis"),
    listen(new Worker(QUALIFICATION_QUEUE, (job) => agentSteps.qualify(job.data.tenderId), { connection, concurrency: 1 }), "Qualification"),
    listen(new Worker(WRITER_QUEUE, (job) => (job.name === "regenerate-section"
      ? agentSteps.regenerate(job.data)
      : agentSteps.write({ tenderId: job.data.tenderId, force: job.data.force })), { connection, concurrency: 1 }), "Writer"),
    listen(new Worker(COMPLIANCE_QUEUE, (job) => agentSteps.review(job.data.tenderId), { connection, concurrency: 1 }), "Compliance"),
    // The Orchestrator: one job runs (or resumes from its Postgres checkpoint) a whole analysis.
    listen(new Worker(ORCHESTRATOR_QUEUE, (job) => processPipelineJob({
      pool,
      checkpointer,
      orchestrationSteps,
      pipelineRunId: job.data.pipelineRunId,
      resume: job.data.resume,
    }), { connection, concurrency: 2 }), "Orchestrator"),
  ];

  return {
    workers,
    async close() {
      await Promise.all(workers.map((worker) => worker.close()));
      connection.disconnect();
      cacheRedis.disconnect();
    },
  };
}
