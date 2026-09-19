import {
  findLatestComplianceRun,
  findLatestProposalFinalVersion,
  findLatestQualification,
  findProposalByTender,
  findTenderById,
  findTenderInsights,
  getCompanyProfile,
  listComplianceFindings,
  listProposalSections,
  listRequirements,
} from "@tenderpilot/database";
import { evaluateApprovalGate } from "./compliance-gate.js";
import { buildProposalExportModel, renderProposalDocx } from "./proposal-docx.js";
import { httpError } from "./queue-jobs.js";

/**
 * Renders the mémoire as a Word file. A draft always shows the current state with the
 * "Document de travail" notice; a final one is rendered once, at validation, and frozen.
 */
export async function renderProposalExport({ tenderId, pool, final = false }) {
  const [tender, proposal, profile] = await Promise.all([
    findTenderById(tenderId, pool),
    findProposalByTender(tenderId, pool),
    getCompanyProfile(pool),
  ]);
  if (!tender) throw httpError(404, "Tender not found");
  if (!proposal) throw httpError(404, "No proposal has been written for this tender");
  const [sections, findings, run, qualification, requirements, finalVersion, insights] = await Promise.all([
    listProposalSections(proposal.id, pool),
    listComplianceFindings(proposal.id, pool),
    findLatestComplianceRun(tenderId, pool),
    findLatestQualification(tenderId, pool),
    listRequirements(tenderId, pool),
    findLatestProposalFinalVersion(tenderId, {}, pool),
    findTenderInsights(tenderId, pool),
  ]);
  if (!sections.length) throw httpError(409, "The proposal has no sections yet");
  const gate = evaluateApprovalGate({ sections, findings, run });
  if (final && !gate.canApprove) throw httpError(409, `Validation refusée : ${gate.reasons.join(" ")}`);
  const baseName = tender.sourceFileName.replace(/\.pdf$/i, "");
  const model = buildProposalExportModel({
    final,
    finalVersion: final ? null : finalVersion,
    openBlocking: gate.openBlocking,
    proposal,
    sections,
    qualification,
    requirements,
    contradictions: insights.contradictions ?? [],
    companyName: profile?.legalName ?? "Entreprise",
    tenderLabel: `Appel d'offres ${baseName}`,
  });
  return {
    proposal,
    buffer: await renderProposalDocx(model),
    fileName: final ? `memoire-technique-${baseName}-FINAL.docx` : `memoire-technique-${baseName}-brouillon.docx`,
  };
}
