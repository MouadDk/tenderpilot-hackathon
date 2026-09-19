import { randomUUID } from "node:crypto";
import { Annotation, END, START, StateGraph } from "@langchain/langgraph";
import { ComplianceFindingSchema } from "@tenderpilot/contracts";
import {
  findLatestQualification,
  findProposalByTender,
  findTenderById,
  getCompanyProfile,
  listComplianceFindings,
  listCompanyDocuments,
  listProposalSections,
  listReferenceProjects,
  listRequirements,
  listTeamMembers,
  listTenderPages,
  replaceComplianceFindings,
  setProposalStatus,
} from "@tenderpilot/database";
import { searchCompanyKnowledge } from "./company-rag.js";
import { COMPLIANCE_PROMPT_VERSION } from "./compliance-prompt.js";
import { carryOverDecisions, companySourceTexts, evaluateComplianceRules, openBlockingFindings } from "./compliance-rules.js";
import { createComplianceModelClient, createEmbeddingClient, createWriterModelClient } from "./model-clients.js";
import { regenerateSection } from "./writer.js";
import { assignRequirementsToSections } from "./writer-sections.js";

const MODEL_SEVERITY = {
  CONTRADICTION_WITH_TENDER: "error",
  UNSUPPORTED_CLAIM: "error",
  EVASIVE_ANSWER: "warning",
};

function comparable(text) {
  return String(text || "").replace(/[’‘`]/g, "'").replace(/\s+/g, " ").trim().toLocaleLowerCase("fr");
}

/**
 * Keeps only model findings that quote the section verbatim and point to one of
 * its requirements, so the reviewer cannot invent a problem either.
 */
export function acceptModelFindings(output, section, sectionRequirementIds) {
  const content = comparable(section.content);
  const editable = section.lastEditedBy === "agent" && section.status !== "approved";
  return output.findings
    .filter((item) => item.quote && comparable(item.quote).length >= 15 && content.includes(comparable(item.quote)))
    .filter((item) => !/\[À COMPLÉTER/i.test(item.quote))
    // Experience is checked in years against the CV by the Qualifier (organizers' rule): a
    // model asking for proof of "comparable projects" would contradict that check.
    .filter((item) => !(section.sectionKey === "team" && /comparables?/i.test(`${item.quote} ${item.message}`)))
    // Reference counts and attestations are already checked by rules (eliminatory blocker,
    // hidden shortfall, action before submission): a model finding would only duplicate them.
    .filter((item) => !(section.sectionKey === "references" && /attest/i.test(`${item.quote} ${item.message}`)))
    .slice(0, 5)
    .map((item) => ({
      severity: MODEL_SEVERITY[item.code],
      code: item.code,
      message: item.message.trim() || "Problème signalé par la revue de conformité.",
      origin: "model",
      repairable: editable,
      proposalSectionId: section.id,
      sectionKey: section.sectionKey,
      requirementId: sectionRequirementIds.has(item.requirementId) ? item.requirementId : undefined,
      quote: item.quote.trim(),
      fingerprint: [item.code, section.sectionKey, comparable(item.quote).slice(0, 80)].join("|"),
    }));
}

const ComplianceState = Annotation.Root({
  round: Annotation({ reducer: (_left, right) => right, default: () => 0 }),
  findings: Annotation({ reducer: (_left, right) => right, default: () => [] }),
  sectionsRepaired: Annotation({ reducer: (left, right) => left + right, default: () => 0 }),
  notes: Annotation({ reducer: (left, right) => left.concat(right), default: () => [] }),
});

/** Review → (repair → review)* loop, bounded by maxRounds repair rounds. */
export function createComplianceGraph({ review, repair, maxRounds = 2 }) {
  return new StateGraph(ComplianceState)
    .addNode("review_proposal", async () => ({ findings: await review() }))
    .addNode("repair_sections", async (state) => {
      const result = await repair(state.findings.filter((item) => item.repairable));
      return { round: state.round + 1, sectionsRepaired: result.repaired, notes: result.notes };
    })
    .addEdge(START, "review_proposal")
    .addConditionalEdges(
      "review_proposal",
      (state) => (state.findings.some((item) => item.repairable) && state.round < maxRounds ? "repair" : "done"),
      { repair: "repair_sections", done: END },
    )
    .addEdge("repair_sections", "review_proposal")
    // Invoked inside an Orchestrator step: never inherit its checkpointer (see extractor.js).
    .compile({ checkpointer: false });
}

function correctionInstruction(findings) {
  return [
    "Corrections demandées par l'agent Compliance (respecte strictement les preuves fournies):",
    ...findings.map((item) => `- ${item.message}${item.quote ? ` Passage concerné : « ${item.quote} ».` : ""}`),
  ].join("\n");
}

export async function runCompliance({
  tenderId,
  pool,
  maxRounds = 2,
  modelClient = createComplianceModelClient(),
  writerModelClient = createWriterModelClient(),
  embeddingClient = createEmbeddingClient(),
  search = searchCompanyKnowledge,
}) {
  const [tender, requirements, qualification, proposal, pages, profile, documents, references, team] = await Promise.all([
    findTenderById(tenderId, pool),
    listRequirements(tenderId, pool),
    findLatestQualification(tenderId, pool),
    findProposalByTender(tenderId, pool),
    listTenderPages(tenderId, pool),
    getCompanyProfile(pool),
    listCompanyDocuments(pool),
    listReferenceProjects(pool),
    listTeamMembers(pool),
  ]);
  if (!tender) throw Object.assign(new Error("Tender not found"), { statusCode: 404 });
  if (!proposal) throw Object.assign(new Error("Write the proposal before running compliance"), { statusCode: 409 });

  const company = { profile, documents, references, team };
  const sourceTexts = companySourceTexts(company);
  const routed = assignRequirementsToSections(requirements);
  const tenderText = pages.map((page) => page.text).join("\n");
  const modelCache = new Map();
  const notes = [];

  async function reviewSection(section) {
    const cacheKey = `${section.id}:${section.version}`;
    if (modelCache.has(cacheKey)) return modelCache.get(cacheKey);
    const sectionRequirements = routed.get(section.sectionKey) ?? [];
    const evidence = section.evidenceSources.map((source) => ({
      id: source.id,
      label: source.label,
      content: (sourceTexts.get(source.id) ?? "").slice(0, 2500),
    }));
    try {
      const output = await modelClient.review({ section, requirements: sectionRequirements, evidence });
      const accepted = acceptModelFindings(output, section, new Set(sectionRequirements.map((item) => item.id)));
      modelCache.set(cacheKey, accepted);
      return accepted;
    } catch (error) {
      notes.push(`Revue sémantique indisponible pour « ${section.title} » : ${String(error.message).slice(0, 160)}`);
      return null;
    }
  }

  async function review() {
    const sections = await listProposalSections(proposal.id, pool);
    const rules = evaluateComplianceRules({ sections, requirements, qualification, company, pages, tenderText });
    const reviewed = await Promise.all(sections.filter((section) => section.content.trim()).map(reviewSection));
    const model = reviewed.filter(Boolean).flat();
    const unavailable = reviewed.filter((item) => item === null).length;
    const status = unavailable
      ? [{
          severity: "warning",
          code: "MODEL_REVIEW_UNAVAILABLE",
          message: `La revue sémantique GPT n'a pas pu analyser ${unavailable} section(s) (service indisponible). Les contrôles déterministes ont bien été appliqués; relancez la conformité plus tard.`,
          origin: "rule",
          repairable: false,
          fingerprint: "MODEL_REVIEW_UNAVAILABLE",
        }]
      : [];
    return [...rules, ...model, ...status];
  }

  async function repair(repairable) {
    const bySection = new Map();
    for (const item of repairable) {
      if (!item.proposalSectionId) continue;
      bySection.set(item.proposalSectionId, [...(bySection.get(item.proposalSectionId) ?? []), item]);
    }
    let repaired = 0;
    const repairNotes = [];
    for (const [sectionId, items] of bySection) {
      try {
        await regenerateSection({
          sectionId,
          instruction: correctionInstruction(items),
          pool,
          modelClient: writerModelClient,
          embeddingClient,
          search,
        });
        repaired += 1;
      } catch (error) {
        repairNotes.push(`Correction automatique impossible (${items[0].sectionKey}) : ${String(error.message).slice(0, 160)}`);
      }
    }
    return { repaired, notes: repairNotes };
  }

  const result = await createComplianceGraph({ review, repair, maxRounds }).invoke({});
  const createdAt = new Date().toISOString();
  const previous = await listComplianceFindings(proposal.id, pool);
  const findings = carryOverDecisions(result.findings, previous).map(({ sectionKey: _sectionKey, ...item }) => ComplianceFindingSchema.parse({
    ...item,
    id: randomUUID(),
    proposalId: proposal.id,
    createdAt,
  }));
  const saved = await replaceComplianceFindings(proposal.id, findings, pool);
  await setProposalStatus(proposal.id, "in_review", pool);
  return {
    proposal,
    findings: saved,
    rounds: result.round,
    sectionsRepaired: result.sectionsRepaired,
    openBlocking: openBlockingFindings(saved).length,
    warnings: [...notes, ...result.notes],
    model: modelClient.model,
    promptVersion: COMPLIANCE_PROMPT_VERSION,
  };
}
