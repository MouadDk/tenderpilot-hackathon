import { normalizeText } from "./writer-sections.js";

const PLACEHOLDER = /\[À COMPLÉTER[^\]]*\]/gi;
const INTERNAL_ID = /\b(?:REF|CV|DOC|PROP)-[A-Z0-9-]+\b/;
const CERTIFICATION = /\b(iso\s?\d{4,5}(?::\d{4})?|qualiopi|pmp|itil(?: v4)?|prince2|cissp|togaf|scrum master|aws solutions architect|azure administrator)\b/gi;
const VALIDITY_CLAIM = /(attestation|certificat du registre|registre de commerce|police d.assurance)[^.]{0,120}(valide|en cours de validit|a jour|à jour)/i;
const REQUIREMENT_MENTION = /(exig|requis|demand|attendu|impos)/i;
const BLANKET_COMPLIANCE = /(r[ée]pond|satisfai|conform|couvr)[^.]{0,60}(l.ensemble|toutes les|tous les|int[ée]gralit)/i;

function withoutPlaceholders(text) {
  return String(text || "").replace(PLACEHOLDER, " ");
}

/** Numbers that carry a fact: two or more digits, amounts written with separators. */
export function factualNumbers(text) {
  return [...withoutPlaceholders(text).matchAll(/\d+(?:[   .,]\d{3})*(?:[.,]\d+)?/g)]
    .map((found) => found[0]
      .replace(/[   ]/g, "")
      .replace(/[.,]0+$/, "")
      .replace(/[.,](?=\d{3}(?:\D|$))/g, ""))
    .filter((value) => value.replace(/\D/g, "").length >= 2);
}

const COMMITMENT_QUANTITY = /\b(\d+)\s*(jours?|semaines?|mois|unités?|forfaits?|heures?|sessions?|licences?)\b/i;
// What the company will deliver during the contract, its milestones, and the tender's own
// grading rules are commitments or tender rules: never something the company must still provide.
const DELIVERABLE = /(rapports?|livrables?|dossier de conception|supports? de formation|code source|binaires|documentation|plan de remédiation|procès-verbal|procès-verbaux)/i;
const DELIVERY_VERB = /(preuve|justification|justificatif|fourniture|livraison|remise|remis|fournir|livrer|remettre|réalisée?s?|échéance)/i;
// Only the references and team sections receive the company's references and CVs: elsewhere,
// "no reference shows X" means the section could not see them, not that they are missing.
const REFERENCE_CLAIM = /\bréférences?\b/i;
const SECTIONS_WITH_REFERENCES = new Set(["references", "team"]);
const MILESTONE = /\bM\s*\+\s*\d+\b/;
const GRADING_RULE = /(crit[eè]res? d.?[ée]valuation|valeur technique|grille de notation|note technique|jugement des offres)/i;
// Clauses the company accepts by bidding (replacement approval, keeping the team).
const CONTRACT_CLAUSE = /(remplacement|maintien de (la composition|l.équipe)|maintenir (la composition|l.équipe)|accord (écrit )?préalable|preuve d.engagement|engagement (formel|écrit))/i;
// Attestations are administrative pieces tracked as actions before submission (Qualifier and
// Compliance), never as a gap in the proposal text.
// Only an item that is about the attestation itself: "2 références supplémentaires avec
// attestation" starts with the missing references and stays a real shortfall.
const SUBMISSION_PIECE = /^\s*(?:(?:fournir|obtenir|demander|joindre|produire)\s+)?(?:les?\s+|l['’]\s*|une?\s+|des\s+)?attestations?\b/i;

/** Why a "missing" item is in fact a commitment or a tender rule, or null when it is a real gap. */
function commitmentReason(item, requirementText) {
  const quantity = COMMITMENT_QUANTITY.exec(item);
  if (quantity && new RegExp(`\\b${quantity[1]}\\s*${quantity[2].slice(0, 4)}`, "i").test(requirementText)) {
    return "reprend une durée ou une quantité de l'avis";
  }
  if (MILESTONE.test(item)) return "reprend un jalon du planning de l'avis";
  if ((DELIVERABLE.test(item) && DELIVERY_VERB.test(item)) || /\b(livraison|livrer|livrée?s?|livrables?)\b/i.test(item)) {
    return "décrit un livrable que le titulaire remettra pendant le marché";
  }
  if (GRADING_RULE.test(item)) return "reprend une règle de notation de l'avis";
  if (CONTRACT_CLAUSE.test(item)) return "reprend une clause contractuelle que le titulaire accepte";
  if (SUBMISSION_PIECE.test(item)) return "est une pièce du dossier, suivie dans les actions avant le dépôt";
  return null;
}

const EXPERIENCE_CLAIM = /(expérience|conduite|projets comparables|justifi|preuve)/i;

function roleStem(role) {
  return String(role).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().split(" ")[0].replace(/s$/, "");
}

/**
 * A "missing experience" item about a role the computed staffing plan fully covers
 * contradicts the Qualifier's check (CV years ≥ the CPS minimum).
 */
function coveredRoleClaim(item, staffingPlan) {
  if (!staffingPlan?.length || !EXPERIENCE_CLAIM.test(item)) return false;
  const text = item.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const role = staffingPlan.find((profile) => text.includes(roleStem(profile.role)));
  return Boolean(role && role.missing === 0);
}

/**
 * Why a "missing" item is not a gap the company must fill, or null when it is a real gap:
 * a commitment or tender rule, a profile the staffing plan covers, or a reference claim
 * made by a section that does not receive the company's references.
 */
export function falseGapReason(item, { requirementText = "", staffingPlan = null, sectionKey = null } = {}) {
  const commitment = commitmentReason(item, requirementText);
  if (commitment) return `${commitment} : c'est un engagement à formuler (« Nous nous engageons à… »), pas un élément à compléter.`;
  if (coveredRoleClaim(item, staffingPlan)) {
    return ": ce profil est couvert par le plan d'affectation calculé (CV conforme à l'expérience minimale exigée).";
  }
  if (sectionKey && !SECTIONS_WITH_REFERENCES.has(sectionKey) && REFERENCE_CLAIM.test(item)) {
    return ": les références de l'entreprise sont présentées et contrôlées dans la section « Références similaires ».";
  }
  return null;
}

// A sentence that talks about the evidence given to the model, not about the offer.
const META_SENTENCE = /[^.!?\n]*\b(les |des |aux )?(preuves|sources) (fournie?s|disponibles|transmise?s|communiquée?s)\b[^.!?\n]*[.!?]?/gi;

function markerText(item) {
  return item.replace(/^\s*\[?\s*À COMPLÉTER\s*:?\s*/i, "").replace(/\]\s*$/, "").trim();
}

function comparableText(text) {
  return text.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[’']/g, " ").replace(/\s+/g, " ").trim().toLowerCase();
}

/**
 * Cleans a draft in code before validation, where asking the model again was not reliable:
 * - removes false gaps (the item and its "[À COMPLÉTER : …]" marker);
 * - removes sentences that comment on the evidence ("les preuves fournies ne…");
 * - adds the marker of every remaining gap the model listed but forgot in the text, so
 *   the gap stays visible in the mémoire and is checked by Compliance.
 * Removing text or restating a listed gap never adds a claim about the company.
 */
export function dropFalseGaps(draft, { requirements = [], staffingPlan = null, sectionKey = null } = {}) {
  const requirementText = requirements.map((item) => item.statement).join(" ");
  const isFalse = (text) => Boolean(falseGapReason(text, { requirementText, staffingPlan, sectionKey }));
  const dropped = draft.missingItems.filter(isFalse);
  const missingItems = [...new Set(draft.missingItems.filter((item) => !isFalse(item)).map(markerText).filter(Boolean))];
  const paragraphs = draft.paragraphs
    .map((paragraph) => ({
      ...paragraph,
      text: paragraph.text
        .replace(PLACEHOLDER, (marker) => (isFalse(markerText(marker)) ? "" : marker))
        .replace(META_SENTENCE, (sentence) => (/\[À COMPLÉTER/i.test(sentence) ? sentence : ""))
        .replace(/[ \t]{2,}/g, " ")
        .trim(),
    }))
    .filter((paragraph) => paragraph.text);
  // A requirement id placed among the sources belongs to addressedRequirementIds.
  const requirementIds = new Set(requirements.map((item) => item.id));
  const misplaced = paragraphs.flatMap((paragraph) => paragraph.sourceIds.filter((id) => requirementIds.has(id)));
  for (const paragraph of paragraphs) paragraph.sourceIds = paragraph.sourceIds.filter((id) => !requirementIds.has(id));
  const addressedRequirementIds = [...new Set([...(draft.addressedRequirementIds ?? []), ...misplaced])];
  const shown = comparableText(paragraphs.map((paragraph) => paragraph.text).join(" "));
  const forgotten = missingItems.filter((item) => !shown.includes(comparableText(item)));
  if (forgotten.length) {
    paragraphs.push({ text: forgotten.map((item) => `[À COMPLÉTER : ${item}]`).join(" "), sourceIds: [] });
  }
  return { draft: { ...draft, paragraphs, missingItems, addressedRequirementIds }, dropped };
}

function numberSet(texts) {
  return new Set(texts.flatMap((text) => factualNumbers(text)));
}

/**
 * Checks one section draft against the evidence it was given. Every returned string
 * is a violation that is sent back to the model for one correction attempt.
 */
export function validateSectionDraft(draft, { evidence, requirements, tenderContext = "", findings = [], staffingPlan = null, maxWords = null, sectionKey = null }) {
  const violations = [];
  // A small margin: the budget is a target, not a reason to cut a necessary fact.
  const wordCount = draft.paragraphs.reduce((total, paragraph) => total + paragraph.text.split(/\s+/).filter(Boolean).length, 0);
  if (maxWords && wordCount > Math.round(maxWords * 1.25)) {
    violations.push(`Section trop longue (${wordCount} mots pour ${maxWords} visés) : supprime les phrases génériques et garde les faits sourcés et les repères À COMPLÉTER.`);
  }
  const knownGaps = [
    ...findings.filter((item) => item.status === "not_satisfied").map((item) => item.reason),
    ...(staffingPlan ?? []).filter((item) => item.missing > 0)
      .map((item) => `${item.missing} ${item.role} (${item.minimumYears} ans) sans CV correspondant`),
  ];
  if (knownGaps.length) {
    const fullText = draft.paragraphs.map((paragraph) => paragraph.text).join(" ");
    if (!draft.missingItems.length || !/\[À COMPLÉTER/i.test(fullText)) {
      violations.push(`Écart(s) connu(s) non signalé(s) par un repère [À COMPLÉTER : ...]: ${knownGaps.join("; ")}.`);
    }
    if (BLANKET_COMPLIANCE.test(withoutPlaceholders(fullText))) {
      violations.push("La section affirme satisfaire toutes les exigences alors qu'un écart est connu; supprime cette affirmation.");
    }
  }
  const evidenceById = new Map(evidence.map((item) => [item.id, item]));
  const requirementIds = new Set(requirements.map((item) => item.id));
  const requirementText = requirements.map((item) => item.statement).join(" ");
  const contextNumbers = numberSet([requirementText, tenderContext]);

  if (!draft.paragraphs.length) violations.push("La section ne contient aucun paragraphe.");

  // Normally removed beforehand by dropFalseGaps; kept here so a draft is never accepted with one.
  for (const item of draft.missingItems) {
    const reason = falseGapReason(item, { requirementText, staffingPlan, sectionKey });
    if (reason) violations.push(`« ${item} » ${reason}`);
  }

  for (const id of draft.addressedRequirementIds) {
    if (!requirementIds.has(id)) violations.push(`L'exigence ${id} n'appartient pas à cette section.`);
  }

  draft.paragraphs.forEach((paragraph, index) => {
    const label = `Paragraphe ${index + 1}`;
    const text = paragraph.text ?? "";
    const unknown = paragraph.sourceIds.filter((id) => !evidenceById.has(id));
    if (unknown.length) violations.push(`${label}: source(s) non fournie(s) ${unknown.join(", ")}.`);
    const cited = paragraph.sourceIds.map((id) => evidenceById.get(id)).filter(Boolean);
    const citedText = cited.map((item) => item.content).join(" ");

    if (INTERNAL_ID.test(withoutPlaceholders(text))) {
      violations.push(`${label}: n'écris pas d'identifiant interne (REF-, CV-, DOC-) dans le texte; cite-le dans sourceIds.`);
    }

    const allowedNumbers = new Set([...contextNumbers, ...numberSet([citedText])]);
    const unsupported = factualNumbers(text).filter((value) => !allowedNumbers.has(value));
    if (unsupported.length) {
      violations.push(`${label}: chiffre(s) non justifié(s) par les sources citées: ${[...new Set(unsupported)].join(", ")}.`);
    }

    const citedNormalized = normalizeText(citedText);
    for (const found of withoutPlaceholders(text).matchAll(CERTIFICATION)) {
      const certification = normalizeText(found[0]);
      const inEvidence = citedNormalized.includes(certification);
      const quotedRequirement = normalizeText(requirementText).includes(certification) && REQUIREMENT_MENTION.test(text);
      if (!inEvidence && !quotedRequirement) {
        violations.push(`${label}: la certification « ${found[0]} » n'est prouvée par aucune source citée.`);
      }
    }

    if (VALIDITY_CLAIM.test(withoutPlaceholders(text))) {
      violations.push(`${label}: n'affirme pas la validité d'une pièce administrative; elle est contrôlée dans le dossier administratif.`);
    }
  });

  return [...new Set(violations)];
}

export function formatWriterFeedback(violations) {
  return violations.map((item, index) => `${index + 1}. ${item}`).join("\n");
}
