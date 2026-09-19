import { buildStaffingPlan, normalizeText, SECTION_PLAN, sectionForRequirement } from "./writer-sections.js";
import { factualNumbers } from "./writer-validator.js";

const PLACEHOLDER = /\[À COMPLÉTER\s*:?\s*([^\]]*)\]/gi;
const INTERNAL_ID = /\b(?:REF|CV|DOC|PROP)-[A-Z0-9-]+\b/;
const VALIDITY_CLAIM = /(attestation|certificat du registre|registre de commerce|police d.assurance)[^.]{0,120}(valide|en cours de validit|a jour|à jour)/i;
const COMPANY_CERTIFICATION = /\b(iso\s?\d{4,5}(?::\d{4})?|qualiopi)\b/gi;
const PERSON_CERTIFICATION = /\b(pmp|itil(?: v4)?|prince2|cissp|togaf|scrum master|aws solutions architect|azure administrator)\b/gi;
const NOT_A_CLAIM = /(exig|requis|demand|impos|attendu|ne (?:d[ée]tenons|disposons|poss[ée]dons) pas|non certifi|sans certif|pas certifi|à obtenir|en cours d.obtention)/i;
const BLANKET_COMPLIANCE = /(r[ée]pond|satisfai|conform|couvr)[^.]{0,60}(l.ensemble|toutes les|tous les|int[ée]gralit)/i;
const SECTION_TITLES = new Map(SECTION_PLAN.map((section) => [section.key, section.title]));

function withoutPlaceholders(text) {
  return String(text || "").replace(PLACEHOLDER, " ");
}

/**
 * Splits on sentence ends but never after initials such as "X.L." (an uppercase letter
 * followed by a period), so a CV holder stays in the same sentence as their facts.
 */
export function sentences(text) {
  return withoutPlaceholders(text)
    .split(/(?<=[a-zà-ÿ0-9)»%][.!?;])\s+|\n+/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function shortQuote(text, max = 160) {
  const clean = String(text || "").replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

function requirementLabel(requirement) {
  const statement = requirement.statement.length > 110 ? `${requirement.statement.slice(0, 109)}…` : requirement.statement;
  return `« ${statement} » (page ${requirement.sourcePage})`;
}

function editable(section) {
  return Boolean(section) && section.lastEditedBy === "agent" && section.status !== "approved";
}

function finding({ severity, code, message, section, requirement, repairable = false, detail = "", quote }) {
  return {
    severity,
    code,
    message,
    origin: "rule",
    repairable,
    proposalSectionId: section?.id,
    sectionKey: section?.sectionKey,
    requirementId: requirement?.id,
    quote,
    fingerprint: [code, section?.sectionKey ?? "", requirement?.id ?? "", detail].join("|"),
  };
}

/**
 * Text of every company source, used to check the numbers a section states. Fields are
 * joined with " ; " so adjacent values ("5028000 2024") are never read as one number
 * with thousands separators.
 */
export function companySourceTexts(company) {
  const join = (values) => values.filter((value) => value !== undefined && value !== null && value !== "").join(" ; ");
  const texts = new Map();
  const profile = company.profile;
  if (profile) {
    texts.set(profile.id, join([
      profile.legalName, profile.legalForm, `siège ${profile.headquarters}`, `créée en ${profile.establishedYear}`,
      `effectif ${profile.employeeCount}`, ...Object.entries(profile.annualRevenueHtMad ?? {}).map(([year, amount]) => `CA ${year} ${amount}`),
      `certifications ${(profile.certifications ?? []).join(", ")}`, `secteurs couverts ${(profile.sectors ?? []).join(", ")}`,
    ]));
  }
  for (const reference of company.references ?? []) {
    texts.set(reference.id, join([
      `client ${reference.client}`, `secteur ${reference.sector}`, `objet ${reference.title}`, reference.amountHtMad,
      reference.startYear, `${reference.durationMonths} mois`,
      `attestation de bonne exécution ${reference.hasCompletionCertificate ? "oui" : "non"}`,
    ]));
  }
  for (const member of company.team ?? []) {
    texts.set(member.id, join([
      member.initials, member.role, `${member.yearsExperience} ans`, member.degree,
      `certifications ${(member.certifications ?? []).join(", ")}`, `langues ${(member.languages ?? []).join(", ")}`,
    ]));
  }
  for (const document of company.documents ?? []) {
    texts.set(document.id, join([document.title, document.issuedAt, document.expiresAt, document.extractedText]));
  }
  return texts;
}

function heldCertification(token, company) {
  const normalized = normalizeText(token);
  const standard = normalized.match(/iso\s?(\d{4,5})/)?.[1];
  if (standard || normalized === "qualiopi") {
    return (company.profile?.certifications ?? []).some((item) => {
      const held = normalizeText(item);
      return standard ? held.replace(/\s/g, "").includes(`iso${standard}`) : held.includes(normalized);
    });
  }
  return (company.team ?? []).some((member) => (member.certifications ?? []).some((item) => normalizeText(item).includes(normalized)));
}

function checkSectionFacts(section, context) {
  const findings = [];
  const { company, sourceTexts, tenderNumbers, requirementNumbers } = context;
  const allCompanyNumbers = new Set(factualNumbers([...sourceTexts.values()].join(" ")));
  const citedNumbers = new Set(factualNumbers(section.evidenceSources.map((source) => sourceTexts.get(source.id) ?? "").join(" ")));
  const allowed = section.lastEditedBy === "human" ? allCompanyNumbers : citedNumbers;
  // Standard numbers ("ISO 45001:2018") are judged by the certification check, not twice.
  const certificationNumbers = new Set([...withoutPlaceholders(section.content).matchAll(/iso\s?(\d{4,5})(?::(\d{4}))?/gi)]
    .flatMap((found) => [found[1], found[2]].filter(Boolean)));
  const unsupported = [...new Set(factualNumbers(section.content))]
    .filter((value) => !allowed.has(value) && !tenderNumbers.has(value) && !certificationNumbers.has(value));
  for (const value of unsupported) {
    findings.push(finding({
      severity: "error",
      code: "UNSUPPORTED_NUMBER",
      message: `Le chiffre « ${value} » n'apparaît ni dans les preuves citées de l'entreprise ni dans l'appel d'offres.`,
      section,
      repairable: editable(section),
      detail: value,
    }));
  }

  const references = company.references ?? [];
  const clients = [...new Set(references.map((reference) => reference.client))];
  const referenceValues = (list) => new Set(list.flatMap((reference) => [String(Math.round(reference.amountHtMad)), String(reference.startYear)]));
  const everyReferenceValue = referenceValues(references);
  for (const sentence of sentences(section.content)) {
    const normalizedSentence = normalizeText(sentence);
    const mentioned = clients.filter((client) => normalizedSentence.includes(normalizeText(client)));
    if (mentioned.length) {
      const own = referenceValues(references.filter((reference) => mentioned.includes(reference.client)));
      const numbers = factualNumbers(sentence).filter((value) => value.length >= 5 || /^(19|20)\d{2}$/.test(value));
      for (const value of numbers) {
        if (!own.has(value) && everyReferenceValue.has(value) && !requirementNumbers.has(value)) {
          findings.push(finding({
            severity: "error",
            code: "REFERENCE_FACT_MISMATCH",
            message: `« ${value} » appartient à une autre référence que celle de ${mentioned.join(" / ")}.`,
            section,
            repairable: editable(section),
            detail: `${mentioned.join("+")}:${value}`,
            quote: shortQuote(sentence),
          }));
        }
      }
    }

    const members = (company.team ?? []).filter((member) => sentence.includes(member.initials));
    if (members.length) {
      const ownYears = new Set(members.map((member) => String(member.yearsExperience)));
      for (const found of sentence.matchAll(/(\d+)\s*(?:ans|années)/gi)) {
        if (!ownYears.has(found[1]) && !requirementNumbers.has(found[1])) {
          findings.push(finding({
            severity: "error",
            code: "TEAM_FACT_MISMATCH",
            message: `${members.map((member) => member.initials).join(" / ")} : « ${found[0]} » ne correspond pas à l'expérience indiquée dans son CV.`,
            section,
            repairable: editable(section),
            detail: `${members.map((member) => member.id).join("+")}:${found[1]}`,
            quote: shortQuote(sentence),
          }));
        }
      }
    }

    if (!NOT_A_CLAIM.test(sentence)) {
      for (const pattern of [COMPANY_CERTIFICATION, PERSON_CERTIFICATION]) {
        for (const found of sentence.matchAll(pattern)) {
          if (!heldCertification(found[0], company)) {
            findings.push(finding({
              severity: "blocker",
              code: "CERTIFICATION_NOT_HELD",
              message: `La certification « ${found[0]} » est affirmée mais n'est détenue ni par l'entreprise ni par un membre de l'équipe. Une fausse déclaration peut entraîner l'élimination.`,
              section,
              repairable: editable(section),
              detail: normalizeText(found[0]),
              quote: shortQuote(sentence),
            }));
          }
        }
      }
    }
  }

  if (VALIDITY_CLAIM.test(withoutPlaceholders(section.content))) {
    findings.push(finding({
      severity: "error",
      code: "ATTESTATION_VALIDITY_CLAIM",
      message: "Le texte affirme qu'une pièce administrative est valide ou à jour; sa validité dépend de la date de dépôt et se contrôle dans le dossier administratif.",
      section,
      repairable: editable(section),
    }));
  }
  if (INTERNAL_ID.test(withoutPlaceholders(section.content))) {
    findings.push(finding({
      severity: "warning",
      code: "INTERNAL_IDENTIFIER",
      message: "Le texte contient un identifiant interne (REF-, CV-, DOC-) qui ne doit pas apparaître dans le mémoire.",
      section,
      repairable: editable(section),
    }));
  }
  for (const found of section.content.matchAll(PLACEHOLDER)) {
    findings.push(finding({
      severity: "error",
      code: "CONTENT_TO_COMPLETE",
      message: `À compléter par l'équipe : ${found[1].trim() || "élément manquant"}.`,
      section,
      detail: normalizeText(found[1]),
      quote: shortQuote(found[0]),
    }));
  }
  return findings;
}

/**
 * Deterministic compliance review of a proposal against its tender, the
 * qualification, and the company evidence. Every check is driven by the
 * requirements and data of the tender under review, never by a specific file.
 */
export function evaluateComplianceRules({ sections, requirements, qualification, company, pages = [], tenderText = "" }) {
  const findings = [];
  const byKey = new Map(sections.map((section) => [section.sectionKey, section]));
  const requirementsById = new Map(requirements.map((item) => [item.id, item]));
  const matches = new Map((qualification?.evidenceMatches ?? []).map((item) => [item.requirementId, item]));
  const requirementNumbers = new Set(factualNumbers(requirements.map((item) => item.statement).join(" ")));
  const context = {
    company,
    sourceTexts: companySourceTexts(company),
    requirementNumbers,
    tenderNumbers: new Set([...requirementNumbers, ...factualNumbers(tenderText)]),
  };

  for (const planned of SECTION_PLAN) {
    if (!byKey.has(planned.key)) {
      findings.push(finding({
        severity: "error",
        code: "MISSING_SECTION",
        message: `La section « ${planned.title} » est absente du mémoire; régénérez le mémoire.`,
        detail: planned.key,
      }));
    }
  }

  for (const blockerId of qualification?.blockerRequirementIds ?? []) {
    const requirement = requirementsById.get(blockerId);
    if (!requirement) continue;
    findings.push(finding({
      severity: "blocker",
      code: "ELIMINATORY_BLOCKER",
      message: `Critère éliminatoire non satisfait : ${requirementLabel(requirement)}. ${matches.get(blockerId)?.reason ?? ""} Le dossier ne peut pas être validé tant que ce blocage n'est pas levé.`.trim(),
      requirement,
    }));
  }

  const addressed = new Set(sections.flatMap((section) => section.requirementIds));
  for (const requirement of requirements) {
    if (!["mandatory", "eliminatory"].includes(requirement.severity) || addressed.has(requirement.id)) continue;
    const key = sectionForRequirement(requirement);
    if (!key) continue;
    const section = byKey.get(key);
    findings.push(finding({
      severity: requirement.severity === "eliminatory" ? "error" : "warning",
      code: "REQUIREMENT_NOT_ADDRESSED",
      message: `L'exigence ${requirementLabel(requirement)} n'est pas traitée explicitement dans la section « ${SECTION_TITLES.get(key)} ».`,
      section,
      requirement,
      repairable: editable(section),
    }));
  }

  const staleIds = sections.flatMap((section) => section.requirementIds.filter((id) => !requirementsById.has(id)).map(() => section));
  for (const section of new Set(staleIds)) {
    findings.push(finding({
      severity: "warning",
      code: "PROPOSAL_OUTDATED",
      message: `Les exigences ont été ré-extraites après la rédaction de « ${section.title} »; la section doit être régénérée.`,
      section,
      repairable: editable(section),
    }));
  }

  for (const section of sections) findings.push(...checkSectionFacts(section, context));

  const team = byKey.get("team");
  const staffingPlan = buildStaffingPlan(requirements.filter((item) => item.category === "team"), company.team ?? []);
  const shortfall = (staffingPlan ?? []).filter((item) => item.missing > 0);
  if (team && shortfall.length) {
    const hidden = !/\[À COMPLÉTER/i.test(team.content) || BLANKET_COMPLIANCE.test(withoutPlaceholders(team.content));
    if (hidden) {
      findings.push(finding({
        severity: "error",
        code: "TEAM_SHORTFALL_HIDDEN",
        message: `L'équipe exigée n'est pas couverte (${shortfall.map((item) => `${item.missing} ${item.role} de ${item.minimumYears} ans`).join(", ")}), mais la section ne le signale pas ou affirme couvrir toutes les exigences.`,
        section: team,
        repairable: editable(team),
      }));
    }
  }

  const referenceSection = byKey.get("references");
  for (const requirement of requirements.filter((item) => item.category === "reference")) {
    if (matches.get(requirement.id)?.status !== "not_satisfied" || !referenceSection) continue;
    if (!/\[À COMPLÉTER/i.test(referenceSection.content) || BLANKET_COMPLIANCE.test(withoutPlaceholders(referenceSection.content))) {
      findings.push(finding({
        severity: "error",
        code: "REFERENCE_SHORTFALL_HIDDEN",
        message: `Les références exigées ne sont pas toutes justifiées (${matches.get(requirement.id).reason}) mais la section ne le signale pas.`,
        section: referenceSection,
        requirement,
        repairable: editable(referenceSection),
      }));
    }
  }

  const seenPieces = new Set();
  const orderedMatches = [...(qualification?.evidenceMatches ?? [])]
    .sort((left, right) => Number(right.status === "not_satisfied") - Number(left.status === "not_satisfied"));
  // The sworn statement is often required alone and inside the dossier list: one action.
  const declarationInDossier = orderedMatches.some((match) => (match.matchedValue?.submissionActions ?? [])
    .some((action) => /déclaration sur l.honneur/i.test(action)));
  for (const match of orderedMatches) {
    const requirement = requirementsById.get(match.requirementId);
    if (!requirement) continue;
    if (declarationInDossier && match.matchedValue?.submissionAction) continue;
    const actions = match.matchedValue?.submissionActions ?? [];
    if (!actions.length) {
      if (match.requirementNature !== "submission_document" || match.status === "satisfied") continue;
      // Answered by a proposal section, by the proposal itself, or due only after the award.
      if (sectionForRequirement(requirement)) continue;
      if (/(dossier technique comprend|cautionnement definitif)/.test(normalizeText(requirement.statement))) continue;
    }
    const statement = normalizeText(requirement.statement);
    const piece = /dossier \w+ comprend/.test(statement) ? undefined : statement.match(/cautionnement provisoire/)?.[0];
    if (piece && seenPieces.has(piece)) continue;
    if (piece) seenPieces.add(piece);
    const pieceMissing = actions.length > 0 || match.status === "not_satisfied";
    findings.push(finding({
      severity: pieceMissing ? "error" : "warning",
      code: "SUBMISSION_ACTION",
      message: `Avant le dépôt : ${requirementLabel(requirement)}. ${actions.length ? `Action : ${actions.join("; ")}.` : match.reason}`,
      requirement,
    }));
  }

  for (const match of qualification?.evidenceMatches ?? []) {
    if (match.matchedValue?.risk !== "technical_score_threshold") continue;
    findings.push(finding({
      severity: "info",
      code: "TECHNICAL_SCORE_THRESHOLD",
      message: match.reason,
      requirement: requirementsById.get(match.requirementId),
    }));
  }

  const unreadable = pages.filter((page) => page.extractionMethod === "unreadable" || (page.warnings ?? []).includes("OCR_REQUIRED"));
  if (unreadable.length) {
    findings.push(finding({
      severity: "warning",
      code: "UNREADABLE_PAGES",
      message: `Page(s) non lue(s) : ${unreadable.map((page) => page.pageNumber).join(", ")}. Des exigences peuvent manquer; vérifiez ces pages dans le PDF original.`,
      detail: unreadable.map((page) => page.pageNumber).join(","),
    }));
  }
  const scanned = pages.filter((page) => page.extractionMethod === "ocr");
  if (scanned.length) {
    findings.push(finding({
      severity: "info",
      code: "OCR_PAGES",
      message: `${scanned.length} page(s) lue(s) par OCR (${scanned.map((page) => page.pageNumber).join(", ")}) : relisez les montants, dates et exigences citées.`,
      detail: scanned.map((page) => page.pageNumber).join(","),
    }));
  }

  return findings;
}

export const BLOCKING_SEVERITIES = new Set(["blocker", "error"]);

/**
 * Findings the text cannot prove fixed (a renewed attestation, a page checked in the
 * PDF). A human "resolved" on them is kept across reviews; any other finding that is
 * detected again is reopened, because the problem is still in the proposal.
 */
export const DECLARATIVE_CODES = new Set([
  "SUBMISSION_ACTION",
  "UNREADABLE_PAGES",
  "OCR_PAGES",
  "TECHNICAL_SCORE_THRESHOLD",
  "MODEL_REVIEW_UNAVAILABLE",
]);

export function carryOverDecisions(findings, previous) {
  const decisions = new Map(previous.filter((item) => item.status !== "open").map((item) => [item.fingerprint, item]));
  return findings.map((item) => {
    const decision = decisions.get(item.fingerprint);
    const keep = decision && (decision.status === "accepted_risk" || DECLARATIVE_CODES.has(item.code));
    return keep ? { ...item, status: decision.status, resolutionNote: decision.resolutionNote } : { ...item, status: "open" };
  });
}

export function openBlockingFindings(findings) {
  return findings.filter((item) => item.status === "open" && BLOCKING_SEVERITIES.has(item.severity));
}
