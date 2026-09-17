import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Worker } from "bullmq";
import IORedis from "ioredis";
import {
  completeExtractionRun,
  createExtractionRun,
  findTenderById,
  getPool,
  replaceTenderPages,
  updateTenderStatus,
} from "@tenderpilot/database";
import {
  DOCUMENT_PROCESSOR_VERSION,
  createOcrPipeline,
  extractPagesFromPdf,
} from "@tenderpilot/document-processing";

export const EXTRACTION_QUEUE = "tender-extraction";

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

  return {
    worker,
    async close() {
      await worker.close();
      connection.disconnect();
    },
  };
}
