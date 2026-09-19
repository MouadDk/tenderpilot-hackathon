import { randomUUID } from "node:crypto";
import { Annotation, END, START, StateGraph } from "@langchain/langgraph";
import { ProposalSectionSchema } from "@tenderpilot/contracts";
import {
  findLatestQualification,
  findProposalByTender,
  findProposalSection,
  findTenderById,
  getCompanyProfile,
  listCompanyDocuments,
  listHumanRevisions,
  listProposalSections,
  listReferenceProjects,
  listRequirements,
  listTeamMembers,
  listTenderPages,
  replaceSectionAfterRegeneration,
  saveAgentSection,
  upsertProposal,
} from "@tenderpilot/database";
import { searchCompanyKnowledge } from "./company-rag.js";
import { createEmbeddingClient, createWriterModelClient } from "./model-clients.js";
import { WRITER_PROMPT_VERSION } from "./writer-prompt.js";
import {
  SECTION_PLAN,
  assignRequirementsToSections,
  buildSectionEvidence,
  buildStaffingPlan,
  extractTenderObject,
} from "./writer-sections.js";
import { dropFalseGaps, formatWriterFeedback, validateSectionDraft } from "./writer-validator.js";

const MAX_ATTEMPTS = 2;

const WriterState = Annotation.Root({
  input: Annotation(),
  attempt: Annotation({ reducer: (_left, right) => right, default: () => 1 }),
  feedback: Annotation({ reducer: (_left, right) => right, default: () => "" }),
  draft: Annotation({ reducer: (_left, right) => right, default: () => null }),
  violations: Annotation({ reducer: (_left, right) => right, default: () => [] }),
});

/** Draft → drop false gaps (code) → validate → (one correction) loop for a single proposal section. */
export function createWriterGraph({ modelClient }) {
  return new StateGraph(WriterState)
    .addNode("write_draft", async (state) => ({
      draft: await modelClient.draft({ input: state.input, feedback: state.feedback }),
    }))
    // Commitments, covered profiles and out-of-scope reference claims are removed by code:
    // the model does not always follow the rule, and a stuck warning blocked the approval.
    .addNode("drop_false_gaps", async (state) => ({
      draft: dropFalseGaps(state.draft, {
        requirements: state.input.requirements,
        staffingPlan: state.input.staffingPlan ?? null,
        sectionKey: state.input.section.key ?? null,
      }).draft,
    }))
    .addNode("validate", async (state) => ({
      violations: validateSectionDraft(state.draft, {
        evidence: state.input.evidence,
        requirements: state.input.requirements,
        tenderContext: state.input.tenderObject ?? "",
        findings: state.input.findings ?? [],
        staffingPlan: state.input.staffingPlan ?? null,
        maxWords: state.input.section.maxWords ?? null,
        sectionKey: state.input.section.key ?? null,
      }),
    }))
    .addNode("prepare_retry", async (state) => ({
      attempt: state.attempt + 1,
      feedback: formatWriterFeedback(state.violations),
    }))
    .addEdge(START, "write_draft")
    .addEdge("write_draft", "drop_false_gaps")
    .addEdge("drop_false_gaps", "validate")
    .addConditionalEdges(
      "validate",
      (state) => (state.violations.length && state.attempt < MAX_ATTEMPTS ? "retry" : "done"),
      { retry: "prepare_retry", done: END },
    )
    .addEdge("prepare_retry", "write_draft")
    // Invoked inside an Orchestrator step: never inherit its checkpointer (see extractor.js).
    .compile({ checkpointer: false });
}

/** Turns a validated (or still invalid) draft into a storable proposal section. */
export function buildSectionRecord({ section, order, proposalId, draft, violations, evidence, requirements }) {
  const evidenceById = new Map(evidence.map((item) => [item.id, item]));
  const citedIds = [...new Set(draft.paragraphs.flatMap((paragraph) => paragraph.sourceIds))];
  const requirementIds = new Set(requirements.map((item) => item.id));
  const missingItems = [...new Set(draft.missingItems.map((item) => item.trim()).filter(Boolean))];
  // Same filter as the content below, so paragraph n and its sources stay aligned.
  const paragraphs = draft.paragraphs.filter((paragraph) => paragraph.text.trim());
  const paragraphSources = paragraphs.map((paragraph) => [...new Set(paragraph.sourceIds)]
    .map((id) => evidenceById.get(id))
    .filter(Boolean)
    .map(({ kind, id, label }) => ({ kind, id, label })));
  return ProposalSectionSchema.parse({
    id: randomUUID(),
    proposalId,
    sectionKey: section.key,
    title: section.title,
    order,
    content: paragraphs.map((paragraph) => paragraph.text.trim()).join("\n\n"),
    status: violations.length || missingItems.length ? "needs_review" : "generated",
    requirementIds: draft.addressedRequirementIds.filter((id) => requirementIds.has(id)),
    evidenceSources: citedIds
      .map((id) => evidenceById.get(id))
      .filter(Boolean)
      .map(({ kind, id, label }) => ({ kind, id, label })),
    paragraphSources,
    missingItems,
    warnings: violations,
    lastEditedBy: "agent",
    updatedAt: new Date().toISOString(),
  });
}

async function loadWriterContext({ tenderId, pool, force }) {
  const [tender, pages, requirements, qualification, profile, documents, references, team] = await Promise.all([
    findTenderById(tenderId, pool),
    listTenderPages(tenderId, pool),
    listRequirements(tenderId, pool),
    findLatestQualification(tenderId, pool),
    getCompanyProfile(pool),
    listCompanyDocuments(pool),
    listReferenceProjects(pool),
    listTeamMembers(pool),
  ]);
  if (!tender) throw Object.assign(new Error("Tender not found"), { statusCode: 404 });
  if (!requirements.length) throw Object.assign(new Error("Extract the tender requirements before writing"), { statusCode: 409 });
  if (!qualification) throw Object.assign(new Error("Qualify the tender before writing the proposal"), { statusCode: 409 });
  if (qualification.decision !== "go" && !force) {
    throw Object.assign(
      new Error(`The latest decision is ${qualification.decision}; confirm explicitly to write a proposal anyway`),
      { statusCode: 409 },
    );
  }
  return {
    tender,
    requirements,
    qualification,
    tenderObject: extractTenderObject(pages),
    company: { profile, documents, references, team },
  };
}

async function buildSectionInput(section, context, { proposalSections, revisions, pool, search, embeddingClient, currentText, instruction }) {
  const sectionRequirements = assignRequirementsToSections(context.requirements).get(section.key);
  let pastProposalChunks = [];
  if (section.ragQuery) {
    const query = [section.ragQuery, context.tenderObject].filter(Boolean).join(" — ");
    pastProposalChunks = await search(query, {
      pool,
      embeddingClient,
      limit: 8,
      sourceTypes: ["document"],
      minimumSimilarity: 0.2,
    });
  }
  const findingsById = new Map(context.qualification.evidenceMatches.map((item) => [item.requirementId, item]));
  const sectionTitles = new Map(proposalSections.map((item) => [item.id, item.title]));
  const staffingPlan = section.key === "team" ? buildStaffingPlan(sectionRequirements, context.company.team) : null;
  // With a computed staffing plan, only the assigned CVs may be presented.
  const assignedIds = staffingPlan ? new Set(staffingPlan.flatMap((item) => item.assigned.map((member) => member.id))) : null;
  const evidence = buildSectionEvidence(section, {
    company: context.company,
    sectionRequirements,
    pastProposalChunks,
  }).filter((item) => !assignedIds || item.kind !== "team_member" || assignedIds.has(item.id));
  return {
    section,
    tenderObject: context.tenderObject,
    requirements: sectionRequirements,
    findings: sectionRequirements
      .map((item) => findingsById.get(item.id))
      .filter(Boolean)
      .map(({ requirementId, status, reason }) => ({ requirementId, status, reason })),
    staffingPlan,
    evidence,
    validatedSections: proposalSections
      .filter((item) => item.sectionKey !== section.key && (item.status === "approved" || item.lastEditedBy === "human"))
      .map((item) => ({ title: item.title, content: item.content.slice(0, 1500) })),
    corrections: revisions
      .filter((item) => item.instruction)
      .slice(-8)
      .map((item) => ({ section: sectionTitles.get(item.proposalSectionId), instruction: item.instruction })),
    currentText,
    instruction,
  };
}

/**
 * Writes every section of the technical proposal. Sections edited by a human or
 * approved are protected and never regenerated here.
 */
export async function generateProposal({
  tenderId,
  pool,
  force = false,
  onlyMissing = false,
  modelClient = createWriterModelClient(),
  embeddingClient = createEmbeddingClient(),
  search = searchCompanyKnowledge,
}) {
  const context = await loadWriterContext({ tenderId, pool, force });
  const existing = await findProposalByTender(tenderId, pool);
  const proposal = await upsertProposal({
    id: existing?.id ?? randomUUID(),
    tenderId,
    qualificationId: context.qualification.id,
    title: `Mémoire technique — ${context.tenderObject ?? context.tender.sourceFileName}`,
  }, pool);
  const graph = createWriterGraph({ modelClient });
  const warnings = [];
  let generated = 0;
  let protectedCount = 0;

  for (const [order, section] of SECTION_PLAN.entries()) {
    const [proposalSections, revisions] = await Promise.all([
      listProposalSections(proposal.id, pool),
      listHumanRevisions(proposal.id, pool),
    ]);
    const current = proposalSections.find((item) => item.sectionKey === section.key);
    if (current && (current.lastEditedBy === "human" || current.status === "approved")) {
      protectedCount += 1;
      continue;
    }
    // Resuming after an interruption: keep the sections already written.
    if (current && onlyMissing) continue;
    const input = await buildSectionInput(section, context, { proposalSections, revisions, pool, search, embeddingClient });
    const result = await graph.invoke({ input });
    const record = buildSectionRecord({
      section,
      order,
      proposalId: proposal.id,
      draft: result.draft,
      violations: result.violations,
      evidence: input.evidence,
      requirements: input.requirements,
    });
    const saved = await saveAgentSection(record, pool);
    if (saved.protected) protectedCount += 1;
    else generated += 1;
    warnings.push(...result.violations.map((item) => `${section.title}: ${item}`));
  }

  return {
    proposal,
    sections: await listProposalSections(proposal.id, pool),
    sectionsTotal: SECTION_PLAN.length,
    sectionsGenerated: generated,
    sectionsProtected: protectedCount,
    warnings,
    model: modelClient.model,
    promptVersion: WRITER_PROMPT_VERSION,
  };
}

/** Rewrites one section on explicit human request; the previous text is kept in history. */
export async function regenerateSection({
  sectionId,
  instruction,
  pool,
  modelClient = createWriterModelClient(),
  embeddingClient = createEmbeddingClient(),
  search = searchCompanyKnowledge,
}) {
  const current = await findProposalSection(sectionId, pool);
  if (!current) throw Object.assign(new Error("Proposal section not found"), { statusCode: 404 });
  if (current.status === "approved") {
    throw Object.assign(new Error("An approved section must be reopened before regeneration"), { statusCode: 409 });
  }
  const section = SECTION_PLAN.find((item) => item.key === current.sectionKey);
  const proposalRow = await pool.query("SELECT tender_id FROM proposals WHERE id = $1", [current.proposalId]);
  const tenderId = proposalRow.rows[0].tender_id;
  const context = await loadWriterContext({ tenderId, pool, force: true });
  const [proposalSections, revisions] = await Promise.all([
    listProposalSections(current.proposalId, pool),
    listHumanRevisions(current.proposalId, pool),
  ]);
  const input = await buildSectionInput(section, context, {
    proposalSections,
    revisions,
    pool,
    search,
    embeddingClient,
    currentText: current.content,
    instruction,
  });
  const result = await createWriterGraph({ modelClient }).invoke({ input });
  const record = buildSectionRecord({
    section,
    order: current.order,
    proposalId: current.proposalId,
    draft: result.draft,
    violations: result.violations,
    evidence: input.evidence,
    requirements: input.requirements,
  });
  return replaceSectionAfterRegeneration(sectionId, { ...record, revisionId: randomUUID() }, instruction, pool);
}
