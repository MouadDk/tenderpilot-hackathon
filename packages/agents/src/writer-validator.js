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

function numberSet(texts) {
  return new Set(texts.flatMap((text) => factualNumbers(text)));
}

/**
 * Checks one section draft against the evidence it was given. Every returned string
 * is a violation that is sent back to the model for one correction attempt.
 */
export function validateSectionDraft(draft, { evidence, requirements, tenderContext = "", findings = [], staffingPlan = null, maxWords = null }) {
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

  // A duration or quantity taken from the tender ("28 jours", "37 unités") is a commitment
  // to state, never something the company must still provide.
  for (const item of draft.missingItems) {
    const commitment = COMMITMENT_QUANTITY.exec(item);
    if (commitment && new RegExp(`\\b${commitment[1]}\\s*${commitment[2].slice(0, 4)}`, "i").test(requirementText)) {
      violations.push(`« ${item} » reprend une durée ou une quantité de l'avis : c'est un engagement à formuler, pas un élément à compléter.`);
    }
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
