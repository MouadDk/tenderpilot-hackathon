import { PostgresSaver } from "@langchain/langgraph-checkpoint-postgres";
import {
  findLatestQualification,
  findPipelineRun,
  findProposalByTender,
  findTenderById,
  findTenderInsights,
  listProposalSections,
  listRequirements,
  listTenderPages,
  updatePipelineRun,
  updatePipelineStep,
} from "@tenderpilot/database";
import { resolve } from "node:path";
import { createOrchestratorGraph, describeFailure, runOrchestration, SECTION_PLAN, userFailure } from "@tenderpilot/agents";
import { countPdfPages } from "@tenderpilot/document-processing";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Adapts each agent to the Orchestrator plan: a step reuses an up-to-date result
 * ("skipped") instead of paying for the same AI work twice, unless `fresh` is set.
 */
/**
 * How long the reading may take: a scanned page costs up to ~45 s of OCR, so an
 * 80-page scan needs far more than a 7-page text PDF. Never less than 10 minutes.
 */
export function ingestionTimeoutFor(pageCount, { minimumMs = 10 * 60_000, perPageMs = 45_000 } = {}) {
  return Math.max(minimumMs, (pageCount || 0) * perPageMs);
}

function contradictionNote(count) {
  if (count === null || count === undefined) return "";
  return count ? `; ${count} contradiction(s) interne(s) détectée(s) dans le dossier` : "; aucune contradiction interne détectée";
}

export function createOrchestrationSteps({ pool, agentSteps, workspaceRoot = process.cwd(), ingestionTimeoutMs, pollMs = 3000 }) {
  return {
    async ingest({ tenderId }) {
      let tender = await findTenderById(tenderId, pool);
      if (!tender) throw new Error("Appel d'offres introuvable.");
      const started = Date.now();
      let waited = false;
      let timeoutMs = ingestionTimeoutMs;
      if (!timeoutMs) {
        const pageCount = tender.pageCount ?? await countPdfPages(resolve(workspaceRoot, tender.filePath)).catch(() => 0);
        timeoutMs = ingestionTimeoutFor(pageCount);
      }
      while (["uploaded", "queued", "processing"].includes(tender.status)) {
        if (Date.now() - started > timeoutMs) {
          throw new Error(`La lecture du PDF dure depuis plus de ${Math.round(timeoutMs / 60_000)} minutes; vérifiez que le service OCR est démarré.`);
        }
        waited = true;
        await sleep(pollMs);
        tender = await findTenderById(tenderId, pool);
      }
      let ran = false;
      let pages = await listTenderPages(tenderId, pool);
      if (tender.status === "failed" || !pages.length) {
        await agentSteps.extractPages(tenderId);
        ran = true;
        pages = await listTenderPages(tenderId, pool);
      }
      if (!pages.length) throw userFailure(describeFailure(new Error(tender.errorMessage || "Aucune page n'a pu être lue dans ce PDF.")).message);
      const ocr = pages.filter((page) => page.extractionMethod === "ocr").length;
      const unreadable = pages.filter((page) => page.extractionMethod === "unreadable").length;
      if (unreadable === pages.length) {
        throw userFailure(`Les ${pages.length} pages sont illisibles : impossible d'extraire des exigences sans inventer. Fournissez un PDF de meilleure qualité ou corrigez l'OCR.`);
      }
      return {
        status: ran || waited ? "done" : "skipped",
        message: `${pages.length} page(s) lue(s), dont ${ocr} par OCR${unreadable ? `; ${unreadable} page(s) illisible(s) signalée(s)` : ""}.`,
      };
    },

    async extract({ tenderId, fresh }) {
      const existing = await listRequirements(tenderId, pool);
      if (existing.length && !fresh) {
        // Requirements extracted before the cross-check existed: run it once.
        const insights = await findTenderInsights(tenderId, pool);
        const contradictions = insights.contradictions ? insights.contradictions.length : await agentSteps.crossCheck(tenderId);
        return { status: "skipped", message: `${existing.length} exigences déjà extraites et citées${contradictionNote(contradictions)}.` };
      }
      const result = await agentSteps.extractRequirements(tenderId);
      if (!result.requirementsAccepted) {
        throw userFailure("Aucune exigence n'a pu être extraite avec une citation vérifiable : le texte lu ne contient pas d'exigence exploitable. Vérifiez la lisibilité du document.");
      }
      return {
        status: "done",
        message: `${result.requirementsAccepted} exigences extraites${result.requirementsRejected ? `, ${result.requirementsRejected} citation(s) rejetée(s)` : ""}${contradictionNote(result.contradictions)}.`,
      };
    },

    async qualify({ tenderId, fresh }) {
      const [requirements, existing] = await Promise.all([listRequirements(tenderId, pool), findLatestQualification(tenderId, pool)]);
      const stale = !existing || requirements.some((item) => item.createdAt > existing.createdAt);
      let ran = false;
      if (stale || fresh) {
        await agentSteps.qualify(tenderId);
        ran = true;
      }
      const qualification = ran ? await findLatestQualification(tenderId, pool) : existing;
      if (!ran && !(await findTenderInsights(tenderId, pool)).marketComparison) await agentSteps.compareMarkets(tenderId);
      const byId = new Map(requirements.map((item) => [item.id, item]));
      const blockers = qualification.blockerRequirementIds
        .map((id) => byId.get(id))
        .filter(Boolean)
        .map((item) => `${item.statement} (page ${item.sourcePage})`);
      return {
        status: ran ? "done" : "skipped",
        message: `Décision ${qualification.decision.replace("_", "-").toUpperCase()}${blockers.length ? ` — ${blockers.length} blocage(s)` : ""}.`,
        decision: qualification.decision,
        blockers,
      };
    },

    async write({ tenderId, fresh, decision }) {
      const existing = await findProposalByTender(tenderId, pool);
      const sections = existing ? await listProposalSections(existing.id, pool) : [];
      const complete = SECTION_PLAN.every((planned) => sections.some((section) => section.sectionKey === planned.key));
      if (existing && complete && !fresh) {
        return { status: "skipped", message: "Mémoire existant conservé (les sections modifiées par un humain sont protégées)." };
      }
      // An incomplete proposal (for example after a crash) is finished, not rewritten.
      const onlyMissing = Boolean(existing) && !complete && !fresh;
      const result = await agentSteps.write({ tenderId, force: decision !== "go", onlyMissing });
      if (onlyMissing) {
        return { status: "done", message: `${result.sectionsGenerated} section(s) manquante(s) complétée(s) après interruption.` };
      }
      return {
        status: "done",
        message: `${result.sectionsGenerated} section(s) rédigée(s)${result.sectionsProtected ? `, ${result.sectionsProtected} protégée(s)` : ""}.`,
      };
    },

    async compliance({ tenderId }) {
      const result = await agentSteps.review(tenderId);
      return {
        status: "done",
        message: `${result.openBlocking} point(s) bloquant(s) à traiter; ${result.sectionsRepaired} correction(s) automatique(s) en ${result.rounds} tour(s).`,
      };
    },
  };
}

export async function createCheckpointer(pool) {
  const checkpointer = new PostgresSaver(pool);
  await checkpointer.setup();
  return checkpointer;
}

/** Runs or resumes one pipeline run and records how it ended. */
export async function processPipelineJob({ pool, checkpointer, orchestrationSteps, pipelineRunId, resume }) {
  const run = await findPipelineRun(pipelineRunId, pool);
  if (!run) throw new Error(`Pipeline run ${pipelineRunId} was not found`);
  await updatePipelineRun(run.id, { status: "running", pendingQuestion: null, errorMessage: null }, pool);

  async function progress(stepKey, patch, { countAttempt = false } = {}) {
    let attempts;
    if (countAttempt) {
      const current = await findPipelineRun(run.id, pool);
      attempts = (current.steps.find((step) => step.key === stepKey)?.attempts ?? 0) + 1;
    }
    await updatePipelineStep(run.id, stepKey, attempts ? { ...patch, attempts, message: null, permanent: false } : patch, pool);
    return attempts;
  }

  const graph = createOrchestratorGraph({ steps: orchestrationSteps, progress, checkpointer });
  try {
    const outcome = await runOrchestration(graph, {
      threadId: run.id,
      tenderId: run.tenderId,
      fresh: Boolean(run.options?.fresh),
      resume,
    });
    if (outcome.status === "waiting_human") {
      await updatePipelineRun(run.id, { status: "waiting_human", pendingQuestion: outcome.question, currentStep: "decision" }, pool);
    } else {
      await updatePipelineRun(run.id, { status: outcome.status, pendingQuestion: null }, pool);
    }
    return { pipelineRunId: run.id, ...outcome };
  } catch (error) {
    await updatePipelineRun(run.id, { status: "failed", errorMessage: describeFailure(error).message.slice(0, 500) }, pool);
    return { pipelineRunId: run.id, status: "failed", error: error.message };
  }
}
