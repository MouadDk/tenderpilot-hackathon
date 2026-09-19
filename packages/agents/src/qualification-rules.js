function normalize(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[’']/g, " ")
    .toLocaleLowerCase("fr")
    .replace(/[^a-z0-9:.]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function source(kind, item, field) {
  return {
    kind,
    id: item.id,
    label: item.title || item.role || item.legalName || item.id,
    ...(field ? { field } : {}),
  };
}

function match(id, status, sources, reason, confidence, matchedValue) {
  return { requirementId: id, status, sources, reason, confidence, matchedValue };
}

const REVENUE_PATTERN = /(chiffre d affaires|revenu annuel)/;
const HEADCOUNT_PATTERN = /effectif.*(?:au moins|minim(?:um|al)(?:e)?(?: de)?)\s+\d+\s+(?:personnes|employes)/;
const REFERENCE_COUNT_PATTERN = /(?:au moins|minim(?:um|al)(?:e)?(?: de)?)\s+\d+\s+references?/;
const CERTIFICATION_PATTERN = /titulaire (?:de la|d une) certification|certification\s+(?:iso\s*\d{4,5}|qualiopi)/;
const ADMINISTRATIVE_DOCUMENT_PATTERN = /(attestation (?:de la )?(?:cnss|caisse nationale de securite sociale)|attestation fiscale|registre de commerce|declaration sur l honneur|dossier administratif|police d assurance|assurance .*responsabilite civile)/;

/**
 * Participation conditions of the règlement (revenue, headcount, held certifications,
 * reference counts) are recognized from their wording, independently of the category
 * or severity chosen by the Extractor, so the Go / No-Go decision stays stable between runs.
 */
export function isParticipationCondition(requirement) {
  const text = normalize(requirement?.statement);
  if (REVENUE_PATTERN.test(text) && /\d/.test(text)) return true;
  return HEADCOUNT_PATTERN.test(text)
    || CERTIFICATION_PATTERN.test(text)
    || REFERENCE_COUNT_PATTERN.test(text);
}

export function classifyRequirementNature(requirement) {
  const text = normalize(requirement.statement);
  if (isParticipationCondition(requirement)) return "eligibility";
  // Attestations are renewable submission documents: their validity on the deadline
  // is a dossier-readiness action checked by Compliance, not a capability gap.
  if (ADMINISTRATIVE_DOCUMENT_PATTERN.test(text)) return "submission_document";
  // Staffing is an execution commitment of the CPS, scored under "Équipe proposée".
  if (requirement.category === "team") return "scored_technical";
  if (requirement.category === "contractual") return "contract_commitment";
  if (requirement.category === "schedule") {
    return /(plis|depot|au plus tard|date limite)/.test(text) ? "submission_document" : "contract_commitment";
  }
  if (requirement.category === "financial") {
    if (/(chiffre d affaires|revenu annuel)/.test(text)) return "eligibility";
    return /(cautionnement|acte d engagement|bordereau des prix|dossier financier)/.test(text)
      ? "submission_document"
      : "contract_commitment";
  }
  if (requirement.category === "administrative") {
    return "eligibility";
  }
  if (requirement.category === "reference") return "eligibility";
  if (requirement.category === "technical") {
    if (/(note technique|sera valorisee|points techniques)/.test(text)) return "scored_technical";
    if (/(dossier technique|presenter la liste|doit fournir les livrables)/.test(text)) return "submission_document";
    return "scored_technical";
  }
  return requirement.severity === "optional" ? "informational" : "scored_technical";
}

/**
 * The nature used for the decision: a project manager below the CPS minimum rejects
 * the offer, so that evidence turns the requirement into an eligibility condition.
 */
export function requirementNatureFor(requirement, evidence) {
  return evidence?.matchedValue?.projectManagerGap ? "eligibility" : classifyRequirementNature(requirement);
}

function parseFrenchNumber(raw) {
  const compact = raw.replace(/\s/g, "").replace(/\.(?=\d{3}(?:\D|$))/g, "").replace(",", ".");
  const value = Number(compact);
  return Number.isFinite(value) ? value : null;
}

export function findSubmissionDate(requirements) {
  for (const requirement of requirements) {
    const text = normalize(requirement.statement);
    if (!/(au plus tard|date limite|ouverture des plis|depot des offres)/.test(text)) continue;
    const found = requirement.statement.match(/\b(\d{1,2})[/-](\d{1,2})[/-](20\d{2})\b/);
    if (found) return `${found[3]}-${found[2].padStart(2, "0")}-${found[1].padStart(2, "0")}`;
  }
  return undefined;
}

function requiredAmount(text) {
  const amounts = [...text.matchAll(/(\d[\d\s.,]*)\s*(?:mad|dirhams?)/gi)]
    .map((item) => parseFrenchNumber(item[1]))
    .filter((item) => item !== null);
  return amounts.length ? Math.max(...amounts) : null;
}

function evaluateRevenue(requirement, profile) {
  const text = normalize(requirement.statement);
  if (!/(chiffre d affaires|revenu annuel)/.test(text)) return null;
  if (!profile) return match(requirement.id, "unknown", [], "Le profil financier de l'entreprise est absent.", 1);
  const threshold = requiredAmount(requirement.statement);
  const revenues = Object.entries(profile.annualRevenueHtMad ?? {})
    .sort(([a], [b]) => b.localeCompare(a))
    .slice(0, /trois derniers|3 derniers/.test(text) ? 3 : undefined)
    .map(([, value]) => Number(value))
    .filter(Number.isFinite);
  if (threshold === null || revenues.length === 0) {
    return match(requirement.id, "needs_review", [source("company_profile", profile, "annualRevenueHtMad")], "Le chiffre d'affaires est disponible, mais le seuil ou la période n'a pas pu être interprété automatiquement.", 0.72);
  }
  const average = revenues.reduce((sum, value) => sum + value, 0) / revenues.length;
  const satisfied = average > threshold;
  return match(
    requirement.id,
    satisfied ? "satisfied" : "not_satisfied",
    [source("company_profile", profile, "annualRevenueHtMad")],
    `Moyenne calculée sur ${revenues.length} exercice(s): ${Math.round(average).toLocaleString("fr-FR")} MAD; seuil exigé: ${threshold.toLocaleString("fr-FR")} MAD.`,
    0.99,
    { averageAnnualRevenueHtMad: average, thresholdHtMad: threshold, yearsEvaluated: revenues.length },
  );
}

function evaluateEmployees(requirement, profile) {
  const text = normalize(requirement.statement);
  if (!/(effectif|employes|personnes)/.test(text)) return null;
  const found = text.match(/(?:au moins|minim(?:um|al)(?:e)?(?: de)?)\s+(\d+)\s+(?:personnes|employes)/);
  if (!found) return null;
  if (!profile) return match(requirement.id, "unknown", [], "L'effectif de l'entreprise est absent.", 1);
  const minimum = Number(found[1]);
  const satisfied = profile.employeeCount >= minimum;
  return match(
    requirement.id,
    satisfied ? "satisfied" : "not_satisfied",
    [source("company_profile", profile, "employeeCount")],
    `Effectif déclaré: ${profile.employeeCount}; minimum exigé: ${minimum}. La pièce CNSS justificative reste à contrôler lors de la constitution du dossier.`,
    0.96,
    { employeeCount: profile.employeeCount, minimum },
  );
}

const DOCUMENT_RULES = [
  { pattern: /(?:cnss|securite sociale)/, type: "social_security_certificate", label: "attestation CNSS" },
  { pattern: /attestation fiscale|situation fiscale/, type: "tax_certificate", label: "attestation fiscale" },
  { pattern: /registre de commerce/, type: "commercial_register", label: "registre de commerce" },
  { pattern: /responsabilite civile|assurance rc/, type: "professional_insurance", label: "assurance responsabilité civile" },
  { pattern: /declaration sur l honneur/, type: "declaration_on_honour", label: "déclaration sur l'honneur" },
];

/** 2026-08-12 → 12/08/2026 */
function frenchDate(isoDate) {
  const [year, month, day] = String(isoDate).slice(0, 10).split("-");
  return day && month && year ? `${day}/${month}/${year}` : String(isoDate);
}

/** Readable name of a company document: its type, not its file name ("attestation-cnss"). */
const DOCUMENT_NAMES = {
  social_security_certificate: "attestation CNSS",
  tax_certificate: "attestation fiscale",
  commercial_register: "attestation du registre de commerce",
  professional_insurance: "attestation d'assurance RC professionnelle",
};

function documentName(document) {
  return DOCUMENT_NAMES[document.type] ?? document.title;
}

function evaluateDocumentDates(document, submissionDate, { requireValidity = false, requireRecent = false } = {}) {
  const name = documentName(document);
  if (!submissionDate) {
    return requireValidity || requireRecent
      ? { status: "needs_review", reason: `La date limite manque pour contrôler ${name}.` }
      : { status: "satisfied" };
  }
  if (document.issuedAt && document.issuedAt > submissionDate) {
    return {
      status: "not_satisfied",
      reason: `${name} délivrée le ${frenchDate(document.issuedAt)}, après la date limite du ${frenchDate(submissionDate)} : point de vigilance, produire une pièce valide à la date de dépôt (pas un motif de No-Go).`,
    };
  }
  if (document.expiresAt && document.expiresAt < submissionDate) {
    return {
      status: "not_satisfied",
      reason: `${name} expirée le ${frenchDate(document.expiresAt)}, à renouveler avant la date limite du ${frenchDate(submissionDate)} : point de vigilance, pas un motif de No-Go.`,
    };
  }
  if ((requireValidity || requireRecent) && !document.issuedAt) {
    return { status: "needs_review", reason: `La date de délivrance de ${name} est absente.` };
  }
  if (requireValidity && !document.expiresAt) {
    return { status: "needs_review", reason: `La date d'expiration de ${name} est absente.` };
  }
  if (requireRecent && document.issuedAt) {
    const issued = new Date(`${document.issuedAt}T00:00:00Z`);
    issued.setUTCMonth(issued.getUTCMonth() + 3);
    if (issued.toISOString().slice(0, 10) < submissionDate) {
      return {
        status: "not_satisfied",
        reason: `${name} délivrée le ${frenchDate(document.issuedAt)} : elle aura plus de trois mois à la date limite du ${frenchDate(submissionDate)}, à renouveler avant le dépôt (point de vigilance, pas un motif de No-Go).`,
      };
    }
  }
  return { status: "satisfied" };
}

function evaluateDocument(requirement, documents, submissionDate) {
  const text = normalize(requirement.statement);
  const rules = DOCUMENT_RULES.filter((item) => item.pattern.test(text));
  if (!rules.length) return null;
  const declarationRule = rules.find((item) => item.type === "declaration_on_honour");
  if (rules.length === 1 && declarationRule) {
    return match(
      requirement.id,
      "needs_review",
      [],
      "La déclaration sur l'honneur doit être générée avec les données de l'entreprise, puis datée, signée et jointe à l'offre.",
      0.99,
      { submissionAction: "generate_sign_and_attach", documentType: declarationRule.type },
    );
  }
  if (rules.length > 1) {
    const found = rules.map((rule) => ({ rule, document: documents.find((item) => item.type === rule.type) }));
    const missing = found
      .filter((item) => !item.document && item.rule.type !== "declaration_on_honour")
      .map((item) => item.rule.label);
    const actions = found
      .filter((item) => item.rule.type === "declaration_on_honour")
      .map((item) => `générer et signer la ${item.rule.label}`);
    const sources = found.filter((item) => item.document).map((item) => source("company_document", item.document));
    const invalid = found
      .filter((item) => item.document)
      .map((item) => ({ ...item, dateResult: evaluateDocumentDates(item.document, submissionDate) }))
      .filter((item) => item.dateResult.status !== "satisfied");
    const hardFailures = [...missing.map((label) => `pièce absente: ${label}`), ...invalid.filter((item) => item.dateResult.status === "not_satisfied").map((item) => item.dateResult.reason)];
    const reviews = invalid.filter((item) => item.dateResult.status === "needs_review").map((item) => item.dateResult.reason);
    const status = hardFailures.length ? "not_satisfied" : reviews.length ? "needs_review" : "satisfied";
    return match(
      requirement.id,
      status,
      sources,
      hardFailures.length
        ? `${missing.length ? "Dossier administratif incomplet" : "Dossier administratif : pièces à renouveler avant le dépôt"} — ${hardFailures.join(" ; ")}`
        : reviews.length
          ? `La validité de certaines pièces doit être revue: ${reviews.join("; ")}.`
          : actions.length
            ? `Les pièces d'éligibilité détectées existaient et étaient valides à la date limite; action de dépôt: ${actions.join("; ")}.`
            : `Les ${rules.length} pièces administratives détectées existaient et étaient valides à la date limite.`,
      0.97,
      {
        requiredDocumentTypes: rules.map((item) => item.type),
        missingDocumentTypes: missing,
        submissionActions: actions,
      },
    );
  }
  const [rule] = rules;
  const candidates = documents.filter((document) => document.type === rule.type);
  if (!candidates.length) {
    return match(requirement.id, "not_satisfied", [], `Aucune ${rule.label} n'est disponible dans les sources entreprise.`, 0.99);
  }
  const document = candidates[0];
  const sources = [source("company_document", document)];
  if (document.status === "missing") {
    return match(requirement.id, "not_satisfied", sources, `${document.title} est marquée ${document.status}.`, 0.99, { status: document.status });
  }
  const requireValidity = /valid/.test(text);
  const requireRecent = /moins de trois mois|delivree depuis/.test(text);
  const dateResult = evaluateDocumentDates(document, submissionDate, { requireValidity, requireRecent });
  if (document.status === "expired" && dateResult.status === "satisfied" && !document.expiresAt) {
    return match(
      requirement.id,
      "needs_review",
      sources,
      `${document.title} est marquée expirée, mais sa date d'expiration est absente; la validité à la date limite doit être contrôlée.`,
      0.86,
      { status: document.status, submissionDate },
    );
  }
  return match(
    requirement.id,
    dateResult.status,
    sources,
    dateResult.reason ?? `${document.title} était disponible et valide à la date limite ${submissionDate}.`,
    dateResult.status === "needs_review" ? 0.86 : 0.99,
    { issuedAt: document.issuedAt, expiresAt: document.expiresAt, submissionDate },
  );
}

function evaluateCertification(requirement, profile, documents, submissionDate) {
  const text = normalize(requirement.statement);
  const iso = text.match(/iso\s*(\d{4,5})(?::(\d{4}))?/);
  const generic = text.match(/certification\s+(?:(?:de|des|du|la|le|l|d)\s+)*([a-z0-9-]{3,})/);
  if (!iso && !generic) return null;
  const requested = iso ? `iso ${iso[1]}${iso[2] ? `:${iso[2]}` : ""}` : generic[1];
  const profileCert = (profile?.certifications ?? []).find((item) => normalize(item).includes(normalize(requested)));
  const document = documents.find((item) => item.type === "certification" && normalize(`${item.title} ${item.extractedText}`).includes(normalize(requested)));
  const sources = [
    ...(profileCert ? [source("company_profile", profile, "certifications")] : []),
    ...(document ? [source("company_document", document)] : []),
  ];
  if (!sources.length) return match(requirement.id, "not_satisfied", [], `La certification ${requested.toUpperCase()} n'est pas présente dans les sources entreprise.`, 0.98);
  if (document) {
    const dateResult = evaluateDocumentDates(document, submissionDate, { requireValidity: /valid/.test(text) });
    if (dateResult.status !== "satisfied") {
      return match(requirement.id, dateResult.status, sources, dateResult.reason, dateResult.status === "needs_review" ? 0.86 : 0.99);
    }
  }
  if (!document) {
    return match(
      requirement.id,
      "satisfied",
      sources,
      `${requested.toUpperCase()} est déclarée dans le profil officiel de l'entreprise. Action: joindre le certificat en cours de validité au dossier.`,
      0.9,
      { certification: requested, submissionActions: [`joindre le certificat ${requested.toUpperCase()} en cours de validité`] },
    );
  }
  return match(requirement.id, "satisfied", sources, `${requested.toUpperCase()} est présente dans les sources entreprise.`, 0.97);
}

function evaluateReferences(requirement, references, submissionDate) {
  const text = normalize(requirement.statement);
  if (!/reference/.test(text)) return null;
  const countFound = text.match(/(?:au moins|minim(?:um|al)(?:e)?(?: de)?)\s+(\d+)\s+references?/);
  if (!countFound) return null;
  const minimum = Number(countFound[1]);
  const sectorFound = text.match(/secteur\s+(?:(?:de|des|du|la|le|l|d)\s+)*([a-z-]{3,})/);
  const sector = sectorFound?.[1];
  const yearsFound = text.match(/(?:cinq|5|trois|3)\s+dernieres annees/);
  const windowYears = yearsFound ? (/cinq|5/.test(yearsFound[0]) ? 5 : 3) : null;
  const deadlineYear = Number((submissionDate ?? new Date().toISOString()).slice(0, 4));
  const requiresCompletionCertificate = /attestations? de bonne execution/.test(text);
  // The blocker is the number of references in the sector (organizers' answer). A missing
  // attestation de bonne exécution can be requested from the client: a vigilance point.
  const eligible = references.filter((reference) => {
    // The company's declared sector is authoritative; client names and titles are not.
    const referenceSector = normalize(`${reference.sector} ${(reference.keywords ?? []).join(" ")}`);
    if (sector && !referenceSector.includes(sector)) return false;
    if (windowYears && reference.startYear < deadlineYear - windowYears) return false;
    return true;
  });
  const withoutCertificate = requiresCompletionCertificate
    ? eligible.filter((reference) => !reference.hasCompletionCertificate)
    : [];
  const satisfied = eligible.length >= minimum;
  // Named by client, never by internal identifier: this text reaches the exported mémoire.
  const submissionActions = withoutCertificate.length
    ? [`demander l'attestation de bonne exécution des références ${withoutCertificate.map((item) => item.client ?? item.title ?? item.id).join(" et ")}`]
    : [];
  const vigilance = withoutCertificate.length
    ? ` Point de vigilance : ${withoutCertificate.length} référence(s) sans attestation de bonne exécution (${withoutCertificate.map((item) => item.id).join(", ")}), à demander aux clients avant le dépôt.`
    : "";
  return match(
    requirement.id,
    satisfied ? "satisfied" : "not_satisfied",
    eligible.map((item) => source("reference_project", item)),
    `${eligible.length} référence(s) dans le secteur${sector ? ` ${eligible[0]?.sector ?? sector}` : ""}${windowYears ? ` sur les ${windowYears} dernières années` : ""} ; minimum exigé : ${minimum}.${vigilance}`,
    0.97,
    { count: eligible.length, minimum, sector, windowYears, requiresCompletionCertificate, withoutCertificate: withoutCertificate.map((item) => item.id), submissionActions },
  );
}

function roleTokens(role) {
  return normalize(role).split(" ").filter((token) => token.length > 3 && !["ingenieur", "senior", "expert"].includes(token));
}

const COUNT_WORDS = { un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, sept: 7, huit: 8 };
const ROLE_STOP_WORDS = new Set(["de", "d", "du", "des", "la", "le", "l", "en"]);

function roleWords(role) {
  return String(role || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLocaleLowerCase("fr")
    .split(/[^a-z]+/)
    .filter((word) => word && !ROLE_STOP_WORDS.has(word))
    .map((word) => word.replace(/s$/, ""));
}

/**
 * Reads a minimum team composition such as "1 chef de projet (10 ans), 3 ingénieurs de
 * développement (4 ans)" into structured profiles.
 */
export function parseTeamComposition(statement) {
  const text = String(statement || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[’']/g, " ")
    .toLocaleLowerCase("fr");
  const profiles = [];
  const pattern = /\b(\d+|un|une|deux|trois|quatre|cinq|six|sept|huit)\s+([a-z][a-z ]*?)\s*(?:\(\s*|,?\s*(?:avec|ayant)\s+(?:au moins\s+)?)(\d+)\s*ans/g;
  for (const found of text.matchAll(pattern)) {
    let count = /^\d+$/.test(found[1]) ? Number(found[1]) : COUNT_WORDS[found[1]];
    let role = found[2].trim();
    // "une équipe composée au minimum d'un chef de projet": the profile follows "d'un".
    const nested = role.match(/(?:^|\s)d (un|une)\s+(.+)$/);
    if (nested) {
      count = 1;
      role = nested[2];
    }
    if (count && roleWords(role).length) profiles.push({ role, count, minimumYears: Number(found[3]) });
  }
  return profiles;
}

/** Assigns real CVs to each required profile, most experienced first, without reuse. */
export function planStaffing(composition, team) {
  const used = new Set();
  return composition.map((profile) => {
    const words = roleWords(profile.role);
    const sameRole = team
      .filter((member) => !used.has(member.id))
      .filter((member) => {
        const memberWords = new Set(roleWords(member.role));
        return words.every((word) => memberWords.has(word));
      })
      .sort((left, right) => right.yearsExperience - left.yearsExperience);
    const candidates = sameRole.filter((member) => member.yearsExperience >= profile.minimumYears).slice(0, profile.count);
    candidates.forEach((member) => used.add(member.id));
    // The most experienced profile below the minimum, to explain the gap ("8 ans pour 9 exigés").
    const closest = sameRole.find((member) => member.yearsExperience < profile.minimumYears);
    return {
      ...profile,
      assigned: candidates,
      shortfall: profile.count - candidates.length,
      closestYears: closest?.yearsExperience ?? null,
    };
  });
}

/**
 * The CPS minimum experience of the project manager is a strict threshold: below it
 * the offer is rejected (organizer's answer), so the gap is a blocker, not a score risk.
 * Other profiles stay a risk on the technical score.
 */
function projectManagerGap(role, minimumYears, team) {
  if (!normalize(role).includes("chef de projet")) return null;
  const best = team
    .filter((member) => normalize(member.role).includes("chef de projet"))
    .sort((left, right) => right.yearsExperience - left.yearsExperience)[0];
  if (best && best.yearsExperience >= minimumYears) return null;
  const gap = best ? minimumYears - best.yearsExperience : null;
  return {
    minimumYears,
    bestYears: best?.yearsExperience ?? null,
    reason: best
      ? `Chef de projet : le CPS exige au moins ${minimumYears} ans d'expérience, le meilleur CV (${best.initials ?? best.id}) en a ${best.yearsExperience}. Écart de ${gap} ${gap > 1 ? "ans" : "an"} : seuil strict, l'offre serait rejetée. Voir si un autre profil peut être proposé.`
      : `Chef de projet : le CPS exige au moins ${minimumYears} ans d'expérience et aucun CV de chef de projet n'est disponible.`,
  };
}

const ACCENTED_WORDS = {
  ingenieur: "ingénieur", ingenieurs: "ingénieurs", developpement: "développement", qualite: "qualité",
  securite: "sécurité", metier: "métier", donnees: "données", systemes: "systèmes", reseaux: "réseaux",
};

/** Role names are parsed without accents; they are shown with them. */
function displayRole(role) {
  return String(role).split(" ").map((word) => ACCENTED_WORDS[word] ?? word).join(" ");
}

/** "architecte technique : 8 ans pour 9 exigés" or "ingénieurs de développement : 3 CV pour 5 demandés (4 ans minimum)". */
export function describeStaffingGap(item) {
  const role = displayRole(item.role);
  if (item.count === 1 && item.closestYears !== null) {
    return `${role} : ${item.closestYears} ans pour ${item.minimumYears} exigés`;
  }
  return `${role} : ${item.assigned.length} CV pour ${item.count} demandé(s) (${item.minimumYears} ans minimum)`;
}

function evaluateTeamComposition(requirement, team) {
  const composition = parseTeamComposition(requirement.statement);
  if (composition.length < 2) return null;
  const plan = planStaffing(composition, team);
  const gaps = plan.filter((item) => item.shortfall > 0);
  const manager = plan.map((item) => projectManagerGap(item.role, item.minimumYears, team)).find(Boolean);
  // The project-manager gap is a blocker, stated on its own: the risk list holds the other roles.
  const riskGaps = gaps.filter((item) => !(manager && normalize(item.role).includes("chef de projet")));
  const summary = riskGaps.length
    ? `Écarts d'équipe (risque sur la note technique, pas un motif de No-Go à lui seul) : ${riskGaps.map(describeStaffingGap).join(" ; ")}.`
    : gaps.length ? "" : `Les ${plan.reduce((total, item) => total + item.count, 0)} profils exigés sont couverts par des CV distincts.`;
  return match(
    requirement.id,
    gaps.length ? "not_satisfied" : "satisfied",
    plan.flatMap((item) => item.assigned.map((member) => source("team_member", member))),
    [manager?.reason, summary].filter(Boolean).join(" "),
    0.97,
    {
      staffingPlan: plan.map(({ assigned, ...item }) => ({ ...item, assignedIds: assigned.map((member) => member.id) })),
      ...(manager ? { projectManagerGap: manager } : {}),
    },
  );
}

function evaluateTeam(requirement, team) {
  const text = normalize(requirement.statement);
  if (requirement.category !== "team") return null;
  const composition = evaluateTeamComposition(requirement, team);
  if (composition) return composition;
  const yearsFound = text.match(/(?:au moins\s+)?(\d+)\s+(?:annees?|ans)\s+d experience/);
  const years = yearsFound ? Number(yearsFound[1]) : null;
  const knownRoles = ["chef de projet", "architecte technique", "ingenieur qualite", "ingenieur de developpement", "consultant", "expert"];
  const requestedRole = knownRoles.find((role) => text.includes(role));
  if (!requestedRole || years === null) return null;
  const tokens = roleTokens(requestedRole);
  const eligible = team.filter((member) => {
    const memberRole = normalize(member.role);
    return tokens.every((token) => memberRole.includes(token)) && member.yearsExperience >= years;
  });
  const manager = eligible.length ? null : projectManagerGap(requestedRole, years, team);
  return match(
    requirement.id,
    eligible.length ? "satisfied" : "not_satisfied",
    eligible.map((item) => source("team_member", item)),
    eligible.length
      ? `${eligible.length} profil(s) ${requestedRole} possèdent au moins ${years} années d'expérience.`
      : manager?.reason ?? `Aucun profil ${requestedRole} ne prouve au moins ${years} années d'expérience.`,
    0.96,
    {
      eligibleCount: eligible.length,
      role: requestedRole,
      minimumYearsExperience: years,
      ...(manager ? { projectManagerGap: manager } : {}),
    },
  );
}

const FRENCH_NUMBERS = {
  quarante: 40, "quarante-cinq": 45, cinquante: 50, "cinquante-cinq": 55, soixante: 60,
  "soixante-cinq": 65, "soixante-dix": 70, "soixante-quinze": 75, "quatre-vingt": 80,
  "quatre-vingts": 80, "quatre-vingt-cinq": 85, cent: 100,
};

function readScore(raw) {
  const words = raw?.trim();
  if (!words) return null;
  if (/^\d+$/.test(words)) return Number(words);
  return FRENCH_NUMBERS[words.replace(/\s+/g, "-")] ?? null;
}

/**
 * The scoring grid's eliminatory threshold depends on the quality of the future technical
 * proposal, so it is reported as a risk for the Writer and Compliance agents, never as
 * a company capability gap.
 */
function evaluateTechnicalScoreThreshold(requirement) {
  const text = normalize(requirement.statement);
  if (!/note technique/.test(text) || !/(inferieure?|minimum|minimale|au moins)/.test(text)) return null;
  const found = text.match(/(?:inferieure? a|minim(?:um|ale) de|au moins)\s+([a-z0-9 ]+?)\s+points?(?:\s+sur\s+(?:les\s+)?([a-z0-9 ]+?)\s+points)?/);
  const minimumScore = readScore(found?.[1]);
  const maximumScore = readScore(found?.[2]);
  const threshold = minimumScore
    ? `${minimumScore}${maximumScore ? `/${maximumScore}` : ""} points`
    : "le seuil indiqué";
  return match(
    requirement.id,
    "needs_review",
    [],
    `Seuil éliminatoire de la note technique: ${threshold}. Il dépend de la qualité du mémoire technique, de l'équipe et des références présentées; risque à maîtriser par le Writer et la Compliance.`,
    0.95,
    { minimumTechnicalScore: minimumScore, maximumTechnicalScore: maximumScore, risk: "technical_score_threshold" },
  );
}

export function evaluateDeterministicRequirement(requirement, company, context = {}) {
  return evaluateRevenue(requirement, company.profile)
    ?? evaluateEmployees(requirement, company.profile)
    ?? evaluateCertification(requirement, company.profile, company.documents, context.submissionDate)
    ?? evaluateTechnicalScoreThreshold(requirement)
    ?? evaluateDocument(requirement, company.documents, context.submissionDate)
    ?? evaluateReferences(requirement, company.references, context.submissionDate)
    ?? evaluateTeam(requirement, company.team);
}
