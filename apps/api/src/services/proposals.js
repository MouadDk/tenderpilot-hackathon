import { randomUUID } from "node:crypto";
import {
  findLatestProposalFinalVersion,
  findLatestQualification,
  findLatestWriterRun,
  findProposalByTender,
  findProposalSection,
  findTenderById,
  listHumanRevisions,
  listProposalSections,
  saveHumanSectionEdit,
  setSectionStatus,
} from "@tenderpilot/database";
import { renderProposalExport } from "./proposal-export.js";
import { effectiveRun, liveQueueStatus, placeholdersIn } from "./run-state.js";
import { enqueueOnce, httpError, jobState } from "./queue-jobs.js";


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
      const [proposal, run, ownStatus] = await Promise.all([
        findProposalByTender(tenderId, pool),
        findLatestWriterRun(tenderId, pool),
        jobState(queue, `write-proposal-${tenderId}`),
      ]);
      const queueStatus = await liveQueueStatus(ownStatus, tenderId, pool, run);
      const currentRun = effectiveRun(run, queueStatus);
      if (!proposal) return { tenderId, queueStatus, run: currentRun, proposal: null, sections: [], revisions: [] };
      const [sections, revisions, finalVersion] = await Promise.all([
        listProposalSections(proposal.id, pool),
        listHumanRevisions(proposal.id, pool),
        findLatestProposalFinalVersion(tenderId, {}, pool),
      ]);
      const sectionStates = await Promise.all(sections.map((item) => jobState(queue, `regenerate-section-${item.id}`)));
      return {
        tenderId,
        queueStatus,
        run: currentRun,
        proposal,
        sections: sections.map((item, index) => ({ ...item, queueStatus: sectionStates[index] })),
        revisions,
        finalVersion,
      };
    },

    async editSection(sectionId, { content, instruction }) {
      const current = await requireSection(sectionId);
      if (current.content.trim() === content.trim()) {
        throw httpError(400, "The section text is unchanged; edit the text itself to save a correction");
      }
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

    /** The current state, always marked as a draft. */
    async exportDocx(tenderId) {
      const { buffer, fileName } = await renderProposalExport({ tenderId, pool, final: false });
      return { buffer, fileName };
    },

    /** The frozen file of the latest "Valider le mémoire final". */
    async finalDocx(tenderId) {
      const version = await findLatestProposalFinalVersion(tenderId, { withFile: true }, pool);
      if (!version) throw httpError(404, "Aucune version finale : validez d'abord le mémoire.");
      return { buffer: version.docx, fileName: version.fileName };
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
