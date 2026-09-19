import { classifyRequirementNature, parseTeamComposition, planStaffing } from "./qualification-rules.js";

export function normalizeText(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[’']/g, " ")
    .toLocaleLowerCase("fr")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * The proposal structure follows what Moroccan tenders ask for in the technical file
 * (mémoire, références, CV, planning) and what the scoring grid rewards
 * (méthodologie / PAQ, équipe, références). It is fixed in code, not chosen by the model.
 */
// maxWords keeps the whole mémoire around 1,300 words (4 to 6 pages, as the organizers expect).
export const SECTION_PLAN = [
  {
    key: "understanding",
    maxWords: 170,
    title: "Compréhension du besoin et engagements",
    goal: "Reformuler l'objet du marché, ses enjeux et les engagements contractuels du titulaire, puis présenter brièvement l'entreprise.",
    companyEvidence: ["profile", "past_proposals"],
    ragQuery: "compréhension du besoin contexte enjeux objectifs",
  },
  {
    key: "methodology",
    maxWords: 200,
    title: "Méthodologie et organisation du projet",
    goal: "Décrire la démarche, les phases, la gouvernance et le pilotage du projet en réponse aux exigences techniques.",
    companyEvidence: ["past_proposals"],
    ragQuery: "méthodologie phases gouvernance comité de pilotage organisation du projet",
  },
  {
    key: "quality",
    maxWords: 150,
    title: "Plan d'assurance qualité",
    goal: "Présenter le dispositif qualité, la recette, la gestion des non-conformités et les certifications détenues par l'entreprise.",
    companyEvidence: ["profile", "past_proposals"],
    ragQuery: "plan d'assurance qualité recette contrôle qualité non-conformité",
  },
  {
    key: "team",
    maxWords: 240,
    title: "Équipe proposée",
    goal: "Présenter l'équipe affectée au marché, profil par profil, en respectant la composition minimale exigée.",
    companyEvidence: ["team"],
  },
  {
    key: "references",
    maxWords: 220,
    title: "Références similaires",
    goal: "Présenter les références similaires de l'entreprise dans le secteur demandé, avec client, objet, montant, année et attestation de bonne exécution.",
    companyEvidence: ["references"],
  },
  {
    key: "planning",
    maxWords: 180,
    title: "Planning d'exécution",
    goal: "Présenter le planning, les jalons, les livrables et les réceptions en respectant les délais du marché.",
    companyEvidence: ["past_proposals"],
    ragQuery: "planning jalons livrables phases réception",
  },
  {
    key: "means",
    maxWords: 110,
    title: "Moyens matériels et logiciels",
    goal: "Présenter les moyens matériels, logiciels et outils affectés à l'exécution du marché.",
    companyEvidence: ["past_proposals"],
    ragQuery: "moyens matériels logiciels outils environnement technique",
  },
];

const SKIPPED_ELIGIBILITY = /(chiffre d affaires|revenu annuel|effectif permanent|effectif .*personnes)/;

/** Chooses the single proposal section that answers each requirement, or none. */
export function sectionForRequirement(requirement) {
  const text = normalizeText(requirement.statement);
  const nature = classifyRequirementNature(requirement);
  if (/moyens materiels|materiels et logiciels|moyens techniques/.test(text)) return "means";
  // Payment, guarantee and penalty clauses are contract terms to accept, not planning content.
  if (/(paiement|retenue de garantie|acompte|facture|penalite|cautionnement definitif)/.test(text)) return "understanding";
  // Deliverables are execution commitments the proposal must plan, even if listed with the dossier.
  if (/livrable/.test(text) && !/dossier (technique|administratif|financier) comprend/.test(text)) return "planning";
  if (nature === "submission_document") return null;
  if (SKIPPED_ELIGIBILITY.test(text)) return null;
  // The grading grid judges the offer; no section answers it (reported as a score risk).
  if (/(note technique|valeur technique|points techniques|jugement des offres|grille de notation)/.test(text)) return null;
  // Team first: a composition such as "1 ingénieur qualité" must not fall into Quality.
  if (requirement.category === "team" || /(chef de projet|equipe|curriculum|profil)/.test(text)) return "team";
  if (/(assurance qualite|plan qualite|non.?conformite|certification|qualite)/.test(text)) return "quality";
  if (requirement.category === "reference" || /reference/.test(text)) return "references";
  if (requirement.category === "schedule" || /(planning|jalon|echeance|m\+\d|reception|calendrier)/.test(text)) return "planning";
  if (requirement.category === "technical") return "methodology";
  if (["contractual", "other"].includes(requirement.category)) return "understanding";
  return null;
}

export function assignRequirementsToSections(requirements) {
  const assigned = new Map(SECTION_PLAN.map((section) => [section.key, []]));
  for (const requirement of requirements) {
    const key = sectionForRequirement(requirement);
    if (key) assigned.get(key).push(requirement);
  }
  return assigned;
}

export function extractTenderObject(pages) {
  const text = pages.map((page) => page.text).join(" ").replace(/\s+/g, " ");
  // Stop at the first comma or period so OCR noise after the object is never kept.
  const found = text.match(/a pour objet (.{10,300}?)(?:,|\.)/i);
  return found ? found[1].trim() : undefined;
}

/**
 * Computes, in code, which CVs cover each profile of the required team composition and
 * how many profiles are still missing, so the Writer cannot claim a complete team.
 */
export function buildStaffingPlan(sectionRequirements, team) {
  const composition = sectionRequirements
    .map((requirement) => parseTeamComposition(requirement.statement))
    .find((profiles) => profiles.length >= 2);
  if (!composition) return null;
  return planStaffing(composition, team).map((item) => ({
    role: item.role,
    required: item.count,
    minimumYears: item.minimumYears,
    assigned: item.assigned.map((member) => ({
      id: member.id,
      initials: member.initials,
      role: member.role,
      yearsExperience: member.yearsExperience,
    })),
    missing: item.shortfall,
  }));
}

function profileEvidence(profile) {
  if (!profile) return [];
  const revenue = Object.entries(profile.annualRevenueHtMad ?? {})
    .map(([year, amount]) => `${year}: ${amount} MAD`)
    .join(", ");
  return [{
    id: profile.id,
    kind: "company_profile",
    label: profile.legalName,
    content: [
      `${profile.legalName}, ${profile.legalForm}, créée en ${profile.establishedYear}, siège à ${profile.headquarters}.`,
      `Effectif permanent: ${profile.employeeCount} personnes. Chiffre d'affaires HT: ${revenue}.`,
      `Certifications détenues: ${(profile.certifications ?? []).join(", ") || "aucune"}.`,
      `Secteurs couverts: ${(profile.sectors ?? []).join(", ")}.`,
    ].join(" "),
  }];
}

function referenceEvidence(references, sectionRequirements) {
  const sectors = sectionRequirements
    .map((requirement) => normalizeText(requirement.statement).match(/secteur\s+(?:(?:de|des|du|la|le|l|d)\s+)*([a-z-]{3,}(?: publiques)?)/)?.[1])
    .filter(Boolean);
  const selected = sectors.length
    ? references.filter((reference) => sectors.some((sector) => normalizeText(reference.sector).includes(sector)))
    : references;
  return selected.map((reference) => ({
    id: reference.id,
    kind: "reference_project",
    label: reference.title,
    content: [
      `Client: ${reference.client}. Secteur: ${reference.sector}. Objet: ${reference.title}.`,
      `Montant HT: ${reference.amountHtMad} MAD. Année de début: ${reference.startYear}. Durée: ${reference.durationMonths} mois.`,
      `Attestation de bonne exécution: ${reference.hasCompletionCertificate ? "oui" : "non"}.`,
    ].join(" "),
  }));
}

function teamEvidence(team) {
  return team.map((member) => ({
    id: member.id,
    kind: "team_member",
    label: `${member.initials} — ${member.role}`,
    content: [
      `${member.initials}, ${member.role}, ${member.yearsExperience} ans d'expérience.`,
      `Diplôme: ${member.degree}. Certifications: ${(member.certifications ?? []).join(", ") || "aucune"}.`,
      `Langues: ${(member.languages ?? []).join(", ")}.`,
    ].join(" "),
  }));
}

/** "MÉMOIRE TECHNIQUE — Client Objet : …" keeps only the part before "Objet". */
export function pastProposalLabel(title) {
  const head = String(title || "Mémoire technique").split(/\s+Objet\s*:/i)[0].trim();
  return head.length > 90 ? `${head.slice(0, 87)}…` : head;
}

/** Groups retrieved past-proposal chunks into one citable passage per document. */
export function pastProposalEvidence(chunks) {
  const byDocument = new Map();
  for (const chunk of chunks) {
    if (chunk.metadata?.kind !== "past_proposal") continue;
    const entry = byDocument.get(chunk.sourceId)
      ?? { id: chunk.sourceId, kind: "past_proposal", label: pastProposalLabel(chunk.sourceTitle), parts: [] };
    entry.parts.push(chunk.content);
    byDocument.set(chunk.sourceId, entry);
  }
  return [...byDocument.values()].map(({ parts, ...entry }) => ({ ...entry, content: parts.join("\n") }));
}

export function buildSectionEvidence(section, { company, sectionRequirements, pastProposalChunks = [] }) {
  const evidence = [];
  for (const kind of section.companyEvidence) {
    if (kind === "profile") evidence.push(...profileEvidence(company.profile));
    if (kind === "references") evidence.push(...referenceEvidence(company.references, sectionRequirements));
    if (kind === "team") evidence.push(...teamEvidence(company.team));
    if (kind === "past_proposals") evidence.push(...pastProposalEvidence(pastProposalChunks));
  }
  return evidence;
}
