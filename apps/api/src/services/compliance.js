import { randomUUID } from "node:crypto";
import {
  findComplianceFinding,
  findLatestComplianceRun,
  findProposalByTender,
  findTenderById,
  listComplianceFindings,
  listProposalSections,
  setComplianceFindingStatus,
  setProposalStatus,
  saveProposalFinalVersion,
} from "@tenderpilot/database";
import { evaluateApprovalGate } from "./compliance-gate.js";
import { enqueueOnce, httpError, jobState } from "./queue-jobs.js";
import { effectiveRun, liveQueueStatus } from "./run-state.js";
import { renderProposalExport } from "./proposal-export.js";

const FINDING_STATUSES = new Set(["open", "resolved", "accepted_risk"]);

export function createComplianceService({ pool, queue }) {
  async function state(tenderId) {
    const tender = await findTenderById(tenderId, pool);
    if (!tender) throw httpError(404, "Tender not found");
    const proposal = await findProposalByTender(tenderId, pool);
    const [run, ownStatus] = await Promise.all([
      findLatestComplianceRun(tenderId, pool),
      jobState(queue, `compliance-${tenderId}`),
    ]);
    const queueStatus = await liveQueueStatus(ownStatus, tenderId, pool, run);
    const [sections, findings] = proposal
      ? await Promise.all([listProposalSections(proposal.id, pool), listComplianceFindings(proposal.id, pool)])
      : [[], []];
    const currentRun = effectiveRun(run, queueStatus);
    return {
      tenderId,
      proposal,
      queueStatus,
      run: currentRun,
      findings,
      gate: evaluateApprovalGate({ sections, findings, run: currentRun }),
    };
  }

  return {
    async run(tenderId) {
      const tender = await findTenderById(tenderId, pool);
      if (!tender) throw httpError(404, "Tender not found");
      const proposal = await findProposalByTender(tenderId, pool);
      if (!proposal) throw httpError(409, "Write the proposal before running compliance");
      const queued = await enqueueOnce(queue, "review-proposal", { tenderId }, `compliance-${tenderId}`);
      return { tenderId, ...queued };
    },

    result: state,

    async updateFinding(findingId, { status, note }) {
      if (!FINDING_STATUSES.has(status)) throw httpError(400, "Invalid finding status");
      const finding = await findComplianceFinding(findingId, pool);
      if (!finding) throw httpError(404, "Compliance finding not found");
      if (status === "accepted_risk" && (!note || note.trim().length < 5)) {
        throw httpError(400, "Explain why the risk is accepted");
      }
      return setComplianceFindingStatus(findingId, status, note?.trim() || undefined, pool);
    },

    async approveProposal(tenderId) {
      const current = await state(tenderId);
      if (!current.proposal) throw httpError(409, "Write the proposal before approving it");
      if (!current.gate.canApprove) {
        throw Object.assign(httpError(409, `Validation refusée : ${current.gate.reasons.join(" ")}`), {
          reasons: current.gate.reasons,
        });
      }
      await setProposalStatus(current.proposal.id, "approved", pool);
      // Freeze the validated mémoire: later edits change the draft, never this version.
      const { buffer, fileName } = await renderProposalExport({ tenderId, pool, final: true });
      await saveProposalFinalVersion({ id: randomUUID(), proposalId: current.proposal.id, tenderId, fileName, docx: buffer }, pool);
      return state(tenderId);
    },
  };
}
