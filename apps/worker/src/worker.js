import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Worker } from "bullmq";
import IORedis from "ioredis";
import {
  completeExtractionRun,
  completeLlmRun,
  completeQualificationRun,
  completeComplianceRun,
  completeWriterRun,
  createExtractionRun,
  createLlmRun,
  createQualificationRun,
  createComplianceRun,
  createWriterRun,
  findProposalByTender,
  findTenderById,
  getPool,
  listTenderPages,
  listRequirements,
  replaceTenderPages,
  replaceRequirements,
  saveQualification,
  updateTenderStatus,
} from "@tenderpilot/database";
import {
  EXTRACTOR_PROMPT_VERSION,
  createExtractorModelClient,
  extractTenderRequirements,
  QUALIFIER_PROMPT_VERSION,
  qualifyTender,
  WRITER_PROMPT_VERSION,
  generateProposal,
  regenerateSection,
  COMPLIANCE_PROMPT_VERSION,
  runCompliance,
} from "@tenderpilot/agents";
import {
  DOCUMENT_PROCESSOR_VERSION,
  createOcrPipeline,
  extractPagesFromPdf,
} from "@tenderpilot/document-processing";

export const EXTRACTION_QUEUE = "tender-extraction";
export const ANALYSIS_QUEUE = "tender-analysis";
export const QUALIFICATION_QUEUE = "tender-qualification";
export const WRITER_QUEUE = "proposal-writer";
export const COMPLIANCE_QUEUE = "proposal-compliance";

export function startWorker() {
  const redisUrl = process.env.REDIS_URL || "redis://localhost:6379";
  const connection = new IORedis(redisUrl, { maxRetriesPerRequest: null });
  const pool = getPool();
  const workspaceRoot = fileURLToPath(new URL("../../../", import.meta.url));

  const worker = new Worker(
    EXTRACTION_QUEUE,
    async (job) => {
      const { tenderId } = job.data;
      const tender = await findTenderById(tenderId, pool);
      if (!tender) throw new Error(`Tender ${tenderId} was not found`);

      const runId = randomUUID();
      await createExtractionRun(
        {
          id: runId,
          tenderId,
          status: "running",
          processorVersion: DOCUMENT_PROCESSOR_VERSION,
        },
        pool,
      );
      await updateTenderStatus(tenderId, "processing", {}, pool);

      const ocrPipeline = createOcrPipeline();
      try {
        const relativeImageDirectory = "data/page-images/" + tenderId;
        const extracted = await extractPagesFromPdf(resolve(workspaceRoot, tender.filePath), {
          ocrPipeline,
          pageImageDirectory: resolve(workspaceRoot, relativeImageDirectory),
          relativeImageDirectory,
        });
        const createdAt = new Date().toISOString();
        const pages = extracted.map((page) => ({
          ...page,
          id: randomUUID(),
          tenderId,
          createdAt,
        }));
        await replaceTenderPages(tenderId, pages, pool);

        const unreadablePages = pages.filter((page) => page.warnings.includes("OCR_REQUIRED"));
        const status = unreadablePages.length ? "needs_review" : "ready";
        const errors = unreadablePages.map((page) => `Page ${page.pageNumber} requires OCR`);
        await completeExtractionRun(
          runId,
          {
            status: unreadablePages.length ? "needs_review" : "completed",
            pagesTotal: pages.length,
            pagesProcessed: pages.length - unreadablePages.length,
            errors,
          },
          pool,
        );
        await updateTenderStatus(tenderId, status, { pageCount: pages.length }, pool);
        return { tenderId, status, pageCount: pages.length };
      } catch (error) {
        await completeExtractionRun(
          runId,
          { status: "failed", pagesTotal: 0, pagesProcessed: 0, errors: [error.message] },
          pool,
        );
        await updateTenderStatus(tenderId, "failed", { errorMessage: error.message }, pool);
        throw error;
      } finally {
        await ocrPipeline.close();
      }
    },
    { connection, concurrency: 2 },
  );

  worker.on("completed", (job, result) => {
    console.log(`Extraction job ${job.id} completed`, result);
  });
  worker.on("failed", (job, error) => {
    console.error(`Extraction job ${job?.id ?? "unknown"} failed`, error);
  });

  const analysisWorker = new Worker(
    ANALYSIS_QUEUE,
    async (job) => {
      const { tenderId } = job.data;
      const [tender, pages] = await Promise.all([
        findTenderById(tenderId, pool),
        listTenderPages(tenderId, pool),
      ]);
      if (!tender) throw new Error(`Tender ${tenderId} was not found`);
      if (!pages.length) throw new Error(`Tender ${tenderId} has no extracted pages`);

      const runId = randomUUID();
      await createLlmRun(
        {
          id: runId,
          tenderId,
          agent: "extractor",
          status: "running",
          model: process.env.AZURE_OPENAI_DEPLOYMENT_NAME || "unconfigured",
          promptVersion: EXTRACTOR_PROMPT_VERSION,
          inputPages: pages.map((page) => page.pageNumber),
        },
        pool,
      );

      try {
        const modelClient = createExtractorModelClient();
        const result = await extractTenderRequirements({ tenderId, pages, modelClient });
        await replaceRequirements(tenderId, result.requirements, pool);
        const status = result.needsReview ? "needs_review" : "completed";
        await completeLlmRun(
          runId,
          {
            status,
            rawResponse: result.rawResponses,
            requirementsTotal: result.requirements.length + result.rejectedCount,
            requirementsAccepted: result.requirements.length,
            warnings: result.warnings,
          },
          pool,
        );
        return {
          tenderId,
          status,
          requirementsAccepted: result.requirements.length,
          requirementsRejected: result.rejectedCount,
        };
      } catch (error) {
        await completeLlmRun(
          runId,
          {
            status: "failed",
            requirementsTotal: 0,
            requirementsAccepted: 0,
            warnings: [],
            errorMessage: error.message,
          },
          pool,
        );
        throw error;
      }
    },
    { connection, concurrency: 1 },
  );

  analysisWorker.on("completed", (job, result) => {
    console.log(`Analysis job ${job.id} completed`, result);
  });
  analysisWorker.on("failed", (job, error) => {
    console.error(`Analysis job ${job?.id ?? "unknown"} failed`, error.message);
  });

  const qualificationWorker = new Worker(
    QUALIFICATION_QUEUE,
    async (job) => {
      const { tenderId } = job.data;
      const [tender, requirements] = await Promise.all([
        findTenderById(tenderId, pool),
        listRequirements(tenderId, pool),
      ]);
      if (!tender) throw new Error(`Tender ${tenderId} was not found`);
      if (!requirements.length) throw new Error(`Tender ${tenderId} has no extracted requirements`);
      const runId = randomUUID();
      await createQualificationRun({
        id: runId,
        tenderId,
        model: process.env.LLM_MODEL || "unconfigured",
        promptVersion: QUALIFIER_PROMPT_VERSION,
        requirementsTotal: requirements.length,
      }, pool);
      try {
        const result = await qualifyTender({ tenderId, requirements, pool });
        await saveQualification(result.qualification, pool);
        await completeQualificationRun(runId, {
          qualificationId: result.qualification.id,
          status: result.qualification.decision === "needs_review" ? "needs_review" : "completed",
          deterministicMatches: result.deterministicMatches,
          semanticMatches: result.semanticMatches,
        }, pool);
        return {
          tenderId,
          decision: result.qualification.decision,
          score: result.qualification.score,
          blockers: result.qualification.blockerRequirementIds.length,
        };
      } catch (error) {
        await completeQualificationRun(runId, { status: "failed", errorMessage: error.message }, pool);
        throw error;
      }
    },
    { connection, concurrency: 1 },
  );

  qualificationWorker.on("completed", (job, result) => {
    console.log(`Qualification job ${job.id} completed`, result);
  });
  qualificationWorker.on("failed", (job, error) => {
    console.error(`Qualification job ${job?.id ?? "unknown"} failed`, error.message);
  });

  const writerWorker = new Worker(
    WRITER_QUEUE,
    async (job) => {
      if (job.name === "regenerate-section") {
        const section = await regenerateSection({
          sectionId: job.data.sectionId,
          instruction: job.data.instruction,
          pool,
        });
        return { sectionId: job.data.sectionId, status: section?.status };
      }

      const { tenderId, force } = job.data;
      const runId = randomUUID();
      await createWriterRun({
        id: runId,
        tenderId,
        model: process.env.AZURE_OPENAI_DEPLOYMENT_NAME || "unconfigured",
        promptVersion: WRITER_PROMPT_VERSION,
      }, pool);
      try {
        const result = await generateProposal({ tenderId, force, pool });
        const needsReview = result.sections.some((item) => item.status === "needs_review");
        await completeWriterRun(runId, {
          proposalId: result.proposal.id,
          status: needsReview ? "needs_review" : "completed",
          sectionsTotal: result.sectionsTotal,
          sectionsGenerated: result.sectionsGenerated,
          sectionsProtected: result.sectionsProtected,
          warnings: result.warnings,
        }, pool);
        return {
          tenderId,
          sectionsGenerated: result.sectionsGenerated,
          sectionsProtected: result.sectionsProtected,
        };
      } catch (error) {
        await completeWriterRun(runId, { status: "failed", errorMessage: error.message }, pool);
        throw error;
      }
    },
    { connection, concurrency: 1 },
  );

  writerWorker.on("completed", (job, result) => {
    console.log(`Writer job ${job.id} completed`, result);
  });
  writerWorker.on("failed", (job, error) => {
    console.error(`Writer job ${job?.id ?? "unknown"} failed`, error.message);
  });

  const complianceWorker = new Worker(
    COMPLIANCE_QUEUE,
    async (job) => {
      const { tenderId } = job.data;
      const proposal = await findProposalByTender(tenderId, pool);
      const runId = randomUUID();
      await createComplianceRun({
        id: runId,
        tenderId,
        proposalId: proposal?.id,
        model: process.env.LLM_MODEL || "unconfigured",
        promptVersion: COMPLIANCE_PROMPT_VERSION,
      }, pool);
      try {
        const result = await runCompliance({ tenderId, pool });
        await completeComplianceRun(runId, {
          status: result.openBlocking ? "needs_review" : "completed",
          rounds: result.rounds,
          sectionsRepaired: result.sectionsRepaired,
          openBlocking: result.openBlocking,
          warnings: result.warnings,
        }, pool);
        return { tenderId, rounds: result.rounds, sectionsRepaired: result.sectionsRepaired, openBlocking: result.openBlocking };
      } catch (error) {
        await completeComplianceRun(runId, { status: "failed", errorMessage: error.message }, pool);
        throw error;
      }
    },
    { connection, concurrency: 1 },
  );

  complianceWorker.on("completed", (job, result) => {
    console.log(`Compliance job ${job.id} completed`, result);
  });
  complianceWorker.on("failed", (job, error) => {
    console.error(`Compliance job ${job?.id ?? "unknown"} failed`, error.message);
  });

  return {
    worker,
    analysisWorker,
    qualificationWorker,
    writerWorker,
    complianceWorker,
    async close() {
      await Promise.all([worker.close(), analysisWorker.close(), qualificationWorker.close(), writerWorker.close(), complianceWorker.close()]);
      connection.disconnect();
    },
  };
}
