import { fileURLToPath } from "node:url";
import IORedis from "ioredis";
import { Queue } from "bullmq";
import { getPool } from "@tenderpilot/database";
import { createCompanyService } from "./services/company.js";
import { createTenderService } from "./services/tenders.js";
import { createAnalysisService } from "./services/analysis.js";
import { createKnowledgeService } from "./services/knowledge.js";
import { createQualificationService } from "./services/qualification.js";
import { createProposalService } from "./services/proposals.js";
import { createComplianceService } from "./services/compliance.js";
import { createPipelineService } from "./services/pipeline.js";

export const EXTRACTION_QUEUE = "tender-extraction";
export const ANALYSIS_QUEUE = "tender-analysis";
export const QUALIFICATION_QUEUE = "tender-qualification";
export const WRITER_QUEUE = "proposal-writer";
export const COMPLIANCE_QUEUE = "proposal-compliance";
export const ORCHESTRATOR_QUEUE = "tender-orchestrator";

export function createApiInfrastructure() {
  const pool = getPool();
  const redisUrl = process.env.REDIS_URL || "redis://localhost:6379";
  const redis = new IORedis(redisUrl, {
    lazyConnect: true,
    maxRetriesPerRequest: 1,
    connectTimeout: 2000,
  });
  redis.on("error", () => {});

  const queueRedis = new IORedis(redisUrl, { maxRetriesPerRequest: 1 });
  queueRedis.on("error", () => {});
  const queue = new Queue(EXTRACTION_QUEUE, { connection: queueRedis });
  const analysisQueue = new Queue(ANALYSIS_QUEUE, { connection: queueRedis });
  const qualificationQueue = new Queue(QUALIFICATION_QUEUE, { connection: queueRedis });
  const writerQueue = new Queue(WRITER_QUEUE, { connection: queueRedis });
  const complianceQueue = new Queue(COMPLIANCE_QUEUE, { connection: queueRedis });
  const orchestratorQueue = new Queue(ORCHESTRATOR_QUEUE, { connection: queueRedis });
  const workspaceRoot = fileURLToPath(new URL("../../../", import.meta.url));
  const uploadDirectory = process.env.UPLOAD_DIR || "data/uploads";
  const ocrServiceUrl = process.env.OCR_SERVICE_URL || "http://localhost:8081";
  const knowledgeService = createKnowledgeService({ pool });

  return {
    pool,
    healthChecks: {
      postgres: async () => {
        await pool.query("SELECT 1");
      },
      redis: async () => {
        if (redis.status === "wait") await redis.connect();
        await redis.ping();
      },
      ocr: async () => {
        const response = await fetch(ocrServiceUrl + "/health", {
          signal: AbortSignal.timeout(2000),
        });
        if (!response.ok) throw new Error("OCR service is unavailable");
      },
    },
    tenderService: createTenderService({ pool, queue, workspaceRoot, uploadDirectory }),
    companyService: createCompanyService({ pool, workspaceRoot, reindex: () => knowledgeService.index() }),
    analysisService: createAnalysisService({ pool, queue: analysisQueue }),
    knowledgeService,
    qualificationService: createQualificationService({ pool, queue: qualificationQueue }),
    proposalService: createProposalService({ pool, queue: writerQueue }),
    complianceService: createComplianceService({ pool, queue: complianceQueue }),
    pipelineService: createPipelineService({ pool, queue: orchestratorQueue }),
    async close() {
      await queue.close();
      await analysisQueue.close();
      await qualificationQueue.close();
      await writerQueue.close();
      await complianceQueue.close();
      await orchestratorQueue.close();
      queueRedis.disconnect();
      if (redis.status !== "end") redis.disconnect();
      await pool.end();
    },
  };
}
