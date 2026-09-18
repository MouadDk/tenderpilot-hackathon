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
import { evaluateDeterministicRequirement, findSubmissionDate } from "./qualification-rules.js";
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

function reviewOnlyMatch(requirement) {
  return finalMatch({
    requirementId: requirement.id,
    status: "needs_review",
    sources: [],
    reason: "Cette exigence concerne un engagement, une pièce à préparer ou une condition d'exécution qui doit être confirmée par un responsable humain.",
    confidence: 0.94,
  });
}

export function buildQualification(tenderId, matches, requirements, submissionDate) {
  const byId = new Map(requirements.map((item) => [item.id, item]));
  const blockers = matches
    .filter((item) => item.status === "not_satisfied" && byId.get(item.requirementId)?.severity === "eliminatory")
    .map((item) => item.requirementId);
  const uncertainCritical = matches.filter((item) =>
    ["unknown", "needs_review"].includes(item.status)
      && ["mandatory", "eliminatory"].includes(byId.get(item.requirementId)?.severity),
  );
  const unmetMandatory = matches.filter((item) =>
    item.status === "not_satisfied" && byId.get(item.requirementId)?.severity === "mandatory",
  );
  const weights = { eliminatory: 3, mandatory: 2, optional: 0.5 };
  const values = { satisfied: 1, needs_review: 0.5, unknown: 0.25, not_satisfied: 0 };
  let earned = 0;
  let possible = 0;
  for (const item of matches) {
    const weight = weights[byId.get(item.requirementId)?.severity] ?? 1;
    possible += weight;
    earned += weight * values[item.status];
  }
  const score = possible ? Math.round(earned / possible * 100) : 0;
  const decision = blockers.length
    ? "no_go"
    : uncertainCritical.length || unmetMandatory.length
      ? "needs_review"
      : "go";
  const warnings = [
    ...uncertainCritical.map((item) => `Exigence critique à revoir: ${byId.get(item.requirementId)?.statement}`),
    ...unmetMandatory.map((item) => `Exigence obligatoire non satisfaite: ${byId.get(item.requirementId)?.statement}`),
  ];
  const summary = decision === "no_go"
    ? `${blockers.length} exigence(s) éliminatoire(s) non satisfaite(s). L'offre est No-Go tant que ces blocages ne sont pas corrigés.`
    : decision === "needs_review"
      ? `Aucun blocage éliminatoire prouvé, mais ${uncertainCritical.length + unmetMandatory.length} exigence(s) critique(s) demandent une décision humaine.`
      : "Toutes les exigences critiques disposent d'une preuve acceptable. L'offre peut poursuivre la revue humaine.";
  return QualificationSchema.parse({
    id: randomUUID(),
    tenderId,
    decision,
    score,
    summary,
    blockerRequirementIds: blockers,
    warnings,
    assumptions: submissionDate ? [`Date limite utilisée pour les contrôles de validité: ${submissionDate}.`] : ["Aucune date limite fiable n'a été détectée; les contrôles de validité incomplets sont signalés pour revue."],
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
    const deterministic = evaluateDeterministicRequirement(requirement, company, { submissionDate });
    if (deterministic) {
      matches.push(finalMatch(deterministic));
      deterministicMatches += 1;
      continue;
    }
    if (!semanticCategories.has(requirement.category)) {
      matches.push(reviewOnlyMatch(requirement));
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
