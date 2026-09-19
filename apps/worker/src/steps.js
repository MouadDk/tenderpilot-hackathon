import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import {
  completeComplianceRun,
  completeExtractionRun,
  completeLlmRun,
  completeQualificationRun,
  completeWriterRun,
  createComplianceRun,
  createExtractionRun,
  createLlmRun,
  createQualificationRun,
  createWriterRun,
  findProposalByTender,
  findTenderById,
  listRequirements,
  listTenderPages,
  replaceRequirements,
  replaceTenderPages,
  saveMarketComparison,
  saveQualification,
  saveTenderContradictions,
  updateTenderStatus,
} from "@tenderpilot/database";
import {
  COMPLIANCE_PROMPT_VERSION,
  EXTRACTOR_PROMPT_VERSION,
  QUALIFIER_PROMPT_VERSION,
  WRITER_PROMPT_VERSION,
  compareTenderWithPastContracts,
  createConsistencyModelClient,
  detectCpsContradictions,
  describeFailure,
  createExtractorModelClient,
  createQualifierModelClient,
  extractTenderRequirements,
  generateProposal,
  qualifyTender,
  regenerateSection,
  runCompliance,
} from "@tenderpilot/agents";
import {
  DOCUMENT_PROCESSOR_VERSION,
  createOcrPipeline,
  createRedisOcrCache,
  extractPagesFromPdf,
} from "@tenderpilot/document-processing";

/**
 * One function per agent. The queue workers (one button per agent) and the
 * Orchestrator call the same functions, so both paths behave identically and
 * leave the same audit trail.
 */
export function createAgentSteps({ pool, workspaceRoot, redis }) {
  const ocrCache = redis ? createRedisOcrCache(redis) : null;
  // Same JSON-with-expiry store for the deterministic LLM calls (Extractor, Qualifier).
  const llmCache = redis ? createRedisOcrCache(redis, { ttlSeconds: 7 * 24 * 60 * 60 }) : null;
  const steps = {
    /**
     * Bonus: contradictions inside the CPS (code checks + model proposals validated by code).
     * Never fails the analysis: the requirements are already saved when it runs.
     */
    async crossCheck(tenderId) {
      try {
        const [pages, requirements] = await Promise.all([listTenderPages(tenderId, pool), listRequirements(tenderId, pool)]);
        const result = await detectCpsContradictions({
          pages,
          requirements,
          modelClient: createConsistencyModelClient({ cache: llmCache }),
        });
        await saveTenderContradictions(tenderId, result, pool);
        return result.contradictions.length;
      } catch (error) {
        console.error(`CPS cross-check failed for ${tenderId}: ${error.message}`);
        return null;
      }
    },

    /** Bonus: comparison with the company's similar past contracts. Never fails the analysis. */
    async compareMarkets(tenderId) {
      try {
        const comparison = await compareTenderWithPastContracts({ tenderId, pool });
        await saveMarketComparison(tenderId, comparison, pool);
        return comparison.similar.length;
      } catch (error) {
        console.error(`Market comparison failed for ${tenderId}: ${error.message}`);
        return null;
      }
    },

    async extractPages(tenderId) {
      const tender = await findTenderById(tenderId, pool);
      if (!tender) throw new Error(`Tender ${tenderId} was not found`);
      const runId = randomUUID();
      await createExtractionRun({ id: runId, tenderId, status: "running", processorVersion: DOCUMENT_PROCESSOR_VERSION }, pool);
      await updateTenderStatus(tenderId, "processing", {}, pool);
      const ocrPipeline = createOcrPipeline();
      try {
        const relativeImageDirectory = "data/page-images/" + tenderId;
        const extracted = await extractPagesFromPdf(resolve(workspaceRoot, tender.filePath), {
          ocrPipeline,
          ocrCache,
          documentHash: tender.fileHash,
          pageImageDirectory: resolve(workspaceRoot, relativeImageDirectory),
          relativeImageDirectory,
        });
        const createdAt = new Date().toISOString();
        const pages = extracted.map((page) => ({ ...page, id: randomUUID(), tenderId, createdAt }));
        await replaceTenderPages(tenderId, pages, pool);
        const unreadablePages = pages.filter((page) => page.warnings.includes("OCR_REQUIRED"));
        const status = unreadablePages.length ? "needs_review" : "ready";
        await completeExtractionRun(runId, {
          status: unreadablePages.length ? "needs_review" : "completed",
          pagesTotal: pages.length,
          pagesProcessed: pages.length - unreadablePages.length,
          errors: unreadablePages.map((page) => `Page ${page.pageNumber} requires OCR`),
        }, pool);
        await updateTenderStatus(tenderId, status, { pageCount: pages.length }, pool);
        return { tenderId, status, pageCount: pages.length, unreadable: unreadablePages.length };
      } catch (error) {
        const failure = describeFailure(error);
        await completeExtractionRun(runId, { status: "failed", pagesTotal: 0, pagesProcessed: 0, errors: [error.message] }, pool);
        await updateTenderStatus(tenderId, "failed", { errorMessage: failure.message }, pool);
        throw Object.assign(error, { userMessage: failure.message, permanent: failure.permanent });
      } finally {
        await ocrPipeline.close();
      }
    },

    async extractRequirements(tenderId) {
      const [tender, pages] = await Promise.all([findTenderById(tenderId, pool), listTenderPages(tenderId, pool)]);
      if (!tender) throw new Error(`Tender ${tenderId} was not found`);
      if (!pages.length) throw new Error(`Tender ${tenderId} has no extracted pages`);
      const runId = randomUUID();
      await createLlmRun({
        id: runId,
        tenderId,
        agent: "extractor",
        status: "running",
        model: process.env.AZURE_OPENAI_DEPLOYMENT_NAME || "unconfigured",
        promptVersion: EXTRACTOR_PROMPT_VERSION,
        inputPages: pages.map((page) => page.pageNumber),
      }, pool);
      try {
        const result = await extractTenderRequirements({ tenderId, pages, modelClient: createExtractorModelClient({ cache: llmCache }) });
        await replaceRequirements(tenderId, result.requirements, pool);
        const status = result.needsReview ? "needs_review" : "completed";
        const contradictions = await steps.crossCheck(tenderId);
        await completeLlmRun(runId, {
          status,
          rawResponse: result.rawResponses,
          requirementsTotal: result.requirements.length + result.rejectedCount,
          requirementsAccepted: result.requirements.length,
          warnings: result.warnings,
        }, pool);
        return { tenderId, status, requirementsAccepted: result.requirements.length, requirementsRejected: result.rejectedCount, contradictions };
      } catch (error) {
        await completeLlmRun(runId, { status: "failed", requirementsTotal: 0, requirementsAccepted: 0, warnings: [], errorMessage: error.message }, pool);
        throw error;
      }
    },

    async qualify(tenderId) {
      const [tender, requirements] = await Promise.all([findTenderById(tenderId, pool), listRequirements(tenderId, pool)]);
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
        const result = await qualifyTender({ tenderId, requirements, pool, modelClient: createQualifierModelClient({ cache: llmCache }) });
        await saveQualification(result.qualification, pool);
        await completeQualificationRun(runId, {
          qualificationId: result.qualification.id,
          status: result.qualification.decision === "needs_review" ? "needs_review" : "completed",
          deterministicMatches: result.deterministicMatches,
          semanticMatches: result.semanticMatches,
        }, pool);
        const similarContracts = await steps.compareMarkets(tenderId);
        return {
          tenderId,
          decision: result.qualification.decision,
          score: result.qualification.score,
          blockers: result.qualification.blockerRequirementIds.length,
          similarContracts,
        };
      } catch (error) {
        await completeQualificationRun(runId, { status: "failed", errorMessage: error.message }, pool);
        throw error;
      }
    },

    async write({ tenderId, force = false, onlyMissing = false }) {
      const runId = randomUUID();
      await createWriterRun({
        id: runId,
        tenderId,
        model: process.env.AZURE_OPENAI_DEPLOYMENT_NAME || "unconfigured",
        promptVersion: WRITER_PROMPT_VERSION,
      }, pool);
      try {
        const result = await generateProposal({ tenderId, force, onlyMissing, pool });
        const needsReview = result.sections.some((item) => item.status === "needs_review");
        await completeWriterRun(runId, {
          proposalId: result.proposal.id,
          status: needsReview ? "needs_review" : "completed",
          sectionsTotal: result.sectionsTotal,
          sectionsGenerated: result.sectionsGenerated,
          sectionsProtected: result.sectionsProtected,
          warnings: result.warnings,
        }, pool);
        return { tenderId, sectionsGenerated: result.sectionsGenerated, sectionsProtected: result.sectionsProtected };
      } catch (error) {
        await completeWriterRun(runId, { status: "failed", errorMessage: error.message }, pool);
        throw error;
      }
    },

    async regenerate({ sectionId, instruction }) {
      const section = await regenerateSection({ sectionId, instruction, pool });
      return { sectionId, status: section?.status };
    },

    async review(tenderId) {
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
  };
  return steps;
}
