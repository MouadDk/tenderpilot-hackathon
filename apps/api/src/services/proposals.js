import { randomUUID } from "node:crypto";
import {
  findLatestQualification,
  findLatestWriterRun,
  findProposalByTender,
  findProposalSection,
  findTenderById,
  getCompanyProfile,
  listHumanRevisions,
  listProposalSections,
  saveHumanSectionEdit,
  setSectionStatus,
} from "@tenderpilot/database";
import { buildProposalExportModel, renderProposalDocx } from "./proposal-docx.js";
import { effectiveRun, placeholdersIn } from "./run-state.js";

function httpError(statusCode, message) {
  return Object.assign(new Error(message), { statusCode });
}

async function jobState(queue, jobId) {
  const job = await queue.getJob(jobId);
  if (!job) return null;
  const state = await job.getState();
  if (["waiting", "delayed", "prioritized"].includes(state)) return "queued";
  if (state === "active") return "running";
  return null;
}

async function enqueueOnce(queue, name, data, jobId) {
  const existing = await queue.getJob(jobId);
  if (existing) {
    const state = await existing.getState();
    if (["active", "waiting", "delayed", "prioritized"].includes(state)) {
      return { jobId, status: state === "active" ? "running" : "queued", alreadyQueued: true };
    }
    await existing.remove();
  }
  await queue.add(name, data, { jobId, attempts: 2, backoff: { type: "exponential", delay: 3000 } });
  return { jobId, status: "queued", alreadyQueued: false };
}

export function createProposalService({ pool, queue }) {
  async function requireSection(sectionId) {
    const section = await findProposalSection(sectionId, pool);
    if (!section) throw httpError(404, "Proposal section not found");
    return section;
  }

  return {
    async generate(tenderId, { force = false } = {}) {
      const tender = await findTenderById(tenderId, pool);
      if (!tender) throw httpError(404, "Tender not found");
      const qualification = await findLatestQualification(tenderId, pool);
      if (!qualification) throw httpError(409, "Qualify the tender before writing the proposal");
      if (qualification.decision !== "go" && !force) {
        throw httpError(409, `The latest decision is ${qualification.decision}; confirm explicitly to write a proposal anyway`);
      }
      const queued = await enqueueOnce(queue, "generate-proposal", { tenderId, force }, `write-proposal-${tenderId}`);
      return { tenderId, ...queued };
    },

    async result(tenderId) {
      const tender = await findTenderById(tenderId, pool);
      if (!tender) throw httpError(404, "Tender not found");
      const [proposal, run, queueStatus] = await Promise.all([
        findProposalByTender(tenderId, pool),
        findLatestWriterRun(tenderId, pool),
        jobState(queue, `write-proposal-${tenderId}`),
      ]);
      const currentRun = effectiveRun(run, queueStatus);
      if (!proposal) return { tenderId, queueStatus, run: currentRun, proposal: null, sections: [], revisions: [] };
      const [sections, revisions] = await Promise.all([
        listProposalSections(proposal.id, pool),
        listHumanRevisions(proposal.id, pool),
      ]);
      const sectionStates = await Promise.all(sections.map((item) => jobState(queue, `regenerate-section-${item.id}`)));
      return {
        tenderId,
        queueStatus,
        run: currentRun,
        proposal,
        sections: sections.map((item, index) => ({ ...item, queueStatus: sectionStates[index] })),
        revisions,
      };
    },

    async editSection(sectionId, { content, instruction }) {
      await requireSection(sectionId);
      // The human text is now authoritative: remaining markers become the to-complete list
      // and the validator warnings, which described the agent draft, no longer apply.
      return saveHumanSectionEdit({
        revisionId: randomUUID(),
        sectionId,
        content,
        instruction,
        missingItems: placeholdersIn(content),
      }, pool);
    },

    async approveSection(sectionId) {
      const section = await requireSection(sectionId);
      if (section.warnings.length && section.lastEditedBy === "agent") {
        throw httpError(409, "Resolve or edit the validator warnings before approving this section");
      }
      return setSectionStatus(sectionId, "approved", pool);
    },

    async reopenSection(sectionId) {
      await requireSection(sectionId);
      return setSectionStatus(sectionId, "needs_review", pool);
    },

    async exportDocx(tenderId) {
      const [tender, proposal, profile] = await Promise.all([
        findTenderById(tenderId, pool),
        findProposalByTender(tenderId, pool),
        getCompanyProfile(pool),
      ]);
      if (!tender) throw httpError(404, "Tender not found");
      if (!proposal) throw httpError(404, "No proposal has been written for this tender");
      const sections = await listProposalSections(proposal.id, pool);
      if (!sections.length) throw httpError(409, "The proposal has no sections yet");
      const model = buildProposalExportModel({
        proposal,
        sections,
        companyName: profile?.legalName ?? "Entreprise",
        tenderLabel: `Appel d'offres ${tender.sourceFileName.replace(/\.pdf$/i, "")}`,
      });
      return {
        buffer: await renderProposalDocx(model),
        fileName: `memoire-technique-${tender.sourceFileName.replace(/\.pdf$/i, "")}.docx`,
      };
    },

    async regenerateSection(sectionId, { instruction }) {
      const section = await requireSection(sectionId);
      if (section.status === "approved") throw httpError(409, "Reopen the approved section before regenerating it");
      const queued = await enqueueOnce(
        queue,
        "regenerate-section",
        { sectionId, instruction },
        `regenerate-section-${sectionId}`,
      );
      return { sectionId, ...queued };
    },
  };
}
