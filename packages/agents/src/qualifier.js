import { randomUUID } from "node:crypto";
import { EvidenceMatchSchema, QualificationSchema } from "@tenderpilot/contracts";
import {
  getCompanyProfile,
  listCompanyDocuments,
  listReferenceProjects,
  listTeamMembers,
} from "@tenderpilot/database";
import { searchCompanyKnowledge } from "./company-rag.js";
import { createEmbeddingClient, createQualifierModelClient } from "./model-clients.js";
import {
  classifyRequirementNature,
  evaluateDeterministicRequirement,
  findSubmissionDate,
  isParticipationCondition,
} from "./qualification-rules.js";
import { QUALIFIER_PROMPT_VERSION } from "./qualifier-prompt.js";

const semanticCategories = new Set(["technical", "reference", "team", "other"]);

function internalSource(chunk) {
  const kinds = {
    profile: "company_profile",
    document: chunk.metadata?.kind === "past_proposal" ? "past_proposal" : "company_document",
    reference: "reference_project",
    team_member: "team_member",
  };
  return {
    kind: kinds[chunk.sourceType],
    id: chunk.sourceId,
    label: chunk.sourceTitle,
  };
}

function finalMatch(candidate) {
  return EvidenceMatchSchema.parse({ ...candidate, id: randomUUID() });
}

function reviewOnlyMatch(requirement, requirementNature) {
  return finalMatch({
    requirementId: requirement.id,
    status: "needs_review",
    sources: [],
    reason: "Cette exigence concerne un engagement, une pièce à préparer ou une condition d'exécution qui doit être confirmée par un responsable humain.",
    confidence: 0.94,
    requirementNature,
    actionRequired: true,
  });
}

export function buildQualification(tenderId, matches, requirements, submissionDate) {
  const byId = new Map(requirements.map((item) => [item.id, item]));
  // Participation conditions reject the offer by definition, so their weight never
  // depends on the severity the Extractor chose for that run.
  const severityOf = (item) => {
    const requirement = byId.get(item.requirementId);
    return isParticipationCondition(requirement) ? "eliminatory" : requirement?.severity;
  };
  const isEliminatoryEligibility = (item) =>
    item.requirementNature === "eligibility" && severityOf(item) === "eliminatory";
  const blockers = matches
    .filter((item) => isEliminatoryEligibility(item) && item.status === "not_satisfied")
    .map((item) => item.requirementId);
  const uncertainEligibility = matches.filter((item) =>
    isEliminatoryEligibility(item) && ["unknown", "needs_review"].includes(item.status),
  );
  const unresolvedMandatory = matches.filter((item) =>
    byId.get(item.requirementId)?.severity === "mandatory"
      && item.status !== "satisfied",
  );
  const actionItems = matches
    .filter((item) => item.actionRequired || (item.status !== "satisfied" && item.requirementNature !== "informational"))
    .map((item) => ({
      requirementId: item.requirementId,
      nature: item.requirementNature,
      message: item.reason,
      blocking: isEliminatoryEligibility(item) && item.status !== "satisfied",
    }));
  const eligibilityMatches = matches.filter((item) => item.requirementNature === "eligibility");
  const weights = { eliminatory: 3, mandatory: 2, optional: 0.5 };
  const values = { satisfied: 1, needs_review: 0.5, unknown: 0.25, not_satisfied: 0 };
  function calculateScore(items, { includeActions = false } = {}) {
    let earned = 0;
    let possible = 0;
    for (const item of items) {
      const weight = weights[severityOf(item)] ?? 1;
      possible += weight;
      const value = includeActions && item.actionRequired
        ? Math.min(values[item.status], 0.5)
        : values[item.status];
      earned += weight * value;
    }
    return possible ? Math.round(earned / possible * 100) : 0;
  }
  const score = calculateScore(eligibilityMatches);
  const readinessScore = calculateScore(matches, { includeActions: true });
  const decision = blockers.length
    ? "no_go"
    : uncertainEligibility.length
      ? "needs_review"
      : "go";
  const warnings = [
    ...uncertainEligibility.map((item) => `Éligibilité éliminatoire à revoir: ${byId.get(item.requirementId)?.statement}`),
    ...unresolvedMandatory.map((item) => `Action obligatoire avant dépôt: ${byId.get(item.requirementId)?.statement}`),
  ];
  const summary = decision === "no_go"
    ? `${blockers.length} critère(s) d'éligibilité éliminatoire(s) non satisfait(s). L'opportunité est No-Go.`
    : decision === "needs_review"
      ? `Aucun échec éliminatoire prouvé, mais ${uncertainEligibility.length} critère(s) d'éligibilité éliminatoire(s) restent à vérifier.`
      : `Les critères d'éligibilité éliminatoires vérifiables sont satisfaits. ${actionItems.length} action(s) restent à traiter avant le dépôt.`;
  return QualificationSchema.parse({
    id: randomUUID(),
    tenderId,
    decision,
    score,
    readinessScore,
    summary,
    blockerRequirementIds: blockers,
    warnings,
    assumptions: submissionDate ? [`Date limite utilisée pour les contrôles de validité: ${submissionDate}.`] : ["Aucune date limite fiable n'a été détectée; les contrôles de validité incomplets sont signalés pour revue."],
    actionItems,
    evidenceMatches: matches,
  });
}

export async function qualifyTender({
  tenderId,
  requirements,
  pool,
  embeddingClient = createEmbeddingClient(),
  modelClient = createQualifierModelClient(),
  search = searchCompanyKnowledge,
}) {
  if (!requirements.length) throw new Error("The tender has no requirements to qualify");
  const [profile, documents, references, team] = await Promise.all([
    getCompanyProfile(pool),
    listCompanyDocuments(pool),
    listReferenceProjects(pool),
    listTeamMembers(pool),
  ]);
  const company = { profile, documents, references, team };
  const submissionDate = findSubmissionDate(requirements);
  const matches = [];
  let deterministicMatches = 0;
  let semanticMatches = 0;

  for (const requirement of requirements) {
    const requirementNature = classifyRequirementNature(requirement);
    const deterministic = evaluateDeterministicRequirement(requirement, company, { submissionDate });
    if (deterministic) {
      const hasSubmissionActions = Array.isArray(deterministic.matchedValue?.submissionActions)
        && deterministic.matchedValue.submissionActions.length > 0;
      matches.push(finalMatch({
        ...deterministic,
        requirementNature,
        actionRequired: hasSubmissionActions || (requirementNature !== "eligibility" && deterministic.status !== "satisfied"),
      }));
      deterministicMatches += 1;
      continue;
    }
    if (!semanticCategories.has(requirement.category)) {
      matches.push(reviewOnlyMatch(requirement, requirementNature));
      continue;
    }
    const evidence = await search(requirement.statement, {
      pool,
      embeddingClient,
      limit: 6,
      minimumSimilarity: 0.28,
    });
    const result = await modelClient.evaluate({ requirement, evidence, context: { submissionDate } });
    const allowed = new Map(evidence.map((item) => [item.sourceId, item]));
    const selected = [...new Set(result.sourceIds)]
      .map((id) => allowed.get(id))
      .filter(Boolean)
      .map(internalSource);
    const status = result.status === "satisfied" && selected.length === 0 ? "unknown" : result.status;
    matches.push(finalMatch({
      requirementId: requirement.id,
      status,
      sources: selected,
      reason: status === result.status ? result.reason : "Le modèle a proposé une satisfaction sans source autorisée; le résultat a été ramené à inconnu.",
      confidence: status === result.status ? result.confidence : 1,
      requirementNature,
      actionRequired: status !== "satisfied",
    }));
    semanticMatches += 1;
  }

  return {
    qualification: buildQualification(tenderId, matches, requirements, submissionDate),
    deterministicMatches,
    semanticMatches,
    model: modelClient.model,
    promptVersion: QUALIFIER_PROMPT_VERSION,
  };
}
