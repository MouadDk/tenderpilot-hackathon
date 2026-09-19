/**
 * Turns the Qualifier's evidence into what a bid manager needs to read: blockers, actions
 * before submission, and risks. Nothing is computed here that the agents did not find.
 */

const DATED_LINE = /(expirée|délivrée) le \d{2}\/\d{2}\/\d{4}/;

function capitalize(text) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function vigilanceLines(reason) {
  const body = reason.includes(" — ") ? reason.split(" — ").slice(1).join(" — ") : reason;
  return body
    .split(" ; ")
    .map((line) => line.replace(/\s*[:(]\s*(?:point de vigilance|pas un motif)[^;]*$/i, "").replace(/\.$/, "").trim())
    .filter((line) => DATED_LINE.test(line));
}

export function summarizeQualification(qualification, requirements = []) {
  if (!qualification) return null;
  const requirementsById = new Map(requirements.map((item) => [item.id, item]));
  const matchesById = new Map(qualification.evidenceMatches.map((item) => [item.requirementId, item]));

  const blockers = qualification.blockerRequirementIds.map((id) => ({
    id,
    reason: matchesById.get(id)?.reason ?? requirementsById.get(id)?.statement ?? "",
    requirement: requirementsById.get(id),
  }));

  const listed = qualification.evidenceMatches.flatMap((match) => [
    ...(match.matchedValue?.submissionActions ?? []).map((text) => ({ text, requirement: requirementsById.get(match.requirementId) })),
    ...(match.requirementNature === "submission_document" && match.status === "not_satisfied"
      ? vigilanceLines(match.reason).map((text) => ({ text, requirement: requirementsById.get(match.requirementId) }))
      : []),
  ]);
  const declarationListed = listed.some((item) => /déclaration sur l.honneur/i.test(item.text));
  const signed = declarationListed
    ? []
    : qualification.evidenceMatches
      .filter((match) => match.matchedValue?.submissionAction)
      .map((match) => ({ text: "générer, dater et signer la déclaration sur l'honneur", requirement: requirementsById.get(match.requirementId) }));
  const seen = new Set();
  const actions = [...listed, ...signed]
    .map((item) => ({ ...item, text: capitalize(item.text.trim()) }))
    .filter((item) => !seen.has(item.text) && seen.add(item.text));

  // Staffing gaps other than the project manager: a risk on the technical score.
  const risks = qualification.evidenceMatches.flatMap((match) => {
    const found = match.reason.match(/Écarts d'équipe \([^)]*\) : (.+)$/);
    return found
      ? found[1].replace(/\.$/, "").split(" ; ").map((text) => ({ text: capitalize(text), requirement: requirementsById.get(match.requirementId) }))
      : [];
  });
  const threshold = qualification.evidenceMatches.find((match) => match.matchedValue?.risk === "technical_score_threshold");
  if (threshold?.matchedValue?.minimumTechnicalScore) {
    risks.push({
      text: `Note technique minimale : ${threshold.matchedValue.minimumTechnicalScore}${threshold.matchedValue.maximumTechnicalScore ? `/${threshold.matchedValue.maximumTechnicalScore}` : ""} points, sinon l'offre est écartée`,
      requirement: requirementsById.get(threshold.requirementId),
    });
  }

  return { decision: qualification.decision, blockers, actions, risks };
}

export const SEVERITY_LABELS = {
  eliminatory: "Éliminatoire",
  mandatory: "Obligatoire",
  optional: "Optionnelle",
};

export const DECISION_LABELS = {
  go: "GO",
  no_go: "NO-GO",
  needs_review: "À vérifier",
};
