import { createHash } from "node:crypto";

function clean(value) {
  return String(value ?? "").replace(/\s+/g, " ").trim();
}

export function splitKnowledgeText(text, { maxCharacters = 1200, overlap = 160 } = {}) {
  const normalized = clean(text);
  if (!normalized) return [];
  if (normalized.length <= maxCharacters) return [normalized];
  const chunks = [];
  let start = 0;
  while (start < normalized.length) {
    let end = Math.min(normalized.length, start + maxCharacters);
    if (end < normalized.length) {
      const wordBoundary = normalized.lastIndexOf(" ", end);
      if (wordBoundary > start + Math.floor(maxCharacters * 0.6)) end = wordBoundary;
    }
    chunks.push(normalized.slice(start, end).trim());
    if (end >= normalized.length) break;
    start = Math.max(start + 1, end - overlap);
    const nextBoundary = normalized.indexOf(" ", start);
    if (nextBoundary > start && nextBoundary < end) start = nextBoundary + 1;
  }
  return chunks;
}

function hashContent(content) {
  return createHash("sha256").update(content, "utf8").digest("hex");
}

function makeChunks({ companyId, sourceType, sourceId, sourceTitle, body, metadata = {} }) {
  return splitKnowledgeText(body).map((content, chunkIndex) => ({
    companyId,
    sourceType,
    sourceId,
    sourceTitle,
    chunkIndex,
    content,
    contentHash: hashContent(content + "\n" + JSON.stringify(metadata)),
    metadata,
  }));
}

export function buildCompanyChunks({ profile, documents = [], references = [], team = [] }) {
  if (!profile) throw new Error("A company profile is required to build the knowledge base");
  const chunks = [];
  chunks.push(...makeChunks({
    companyId: profile.id,
    sourceType: "profile",
    sourceId: profile.id,
    sourceTitle: profile.legalName,
    body: [
      `Entreprise: ${profile.legalName}. Forme juridique: ${profile.legalForm}.`,
      `Identifiants: ${Object.entries(profile.identifiers ?? {}).map(([key, value]) => `${key} ${value}`).join(", ")}.`,
      `Siège: ${profile.headquarters}. Création: ${profile.establishedYear}. Effectif permanent: ${profile.employeeCount}.`,
      `Chiffres d'affaires HT en MAD: ${Object.entries(profile.annualRevenueHtMad ?? {}).map(([year, amount]) => `${year}: ${amount}`).join(", ")}.`,
      `Certifications: ${(profile.certifications ?? []).join(", ") || "aucune déclarée"}.`,
      `Secteurs couverts: ${(profile.sectors ?? []).join(", ") || "non renseignés"}.`,
    ].join(" "),
    metadata: { kind: "company_profile" },
  }));

  for (const document of documents) {
    // No stored status here: validity depends on each tender's deadline, so only the
    // raw dates are indexed and the Qualifier computes validity per tender.
    const header = [
      `Document: ${document.title}. Type: ${document.type}.`,
      document.issuedAt ? `Date de délivrance: ${document.issuedAt}.` : "",
      document.expiresAt ? `Date d'expiration: ${document.expiresAt}.` : "",
      `Fichier: ${document.fileName}.`,
    ].filter(Boolean).join(" ");
    chunks.push(...makeChunks({
      companyId: profile.id,
      sourceType: "document",
      sourceId: document.id,
      sourceTitle: document.title,
      body: `${header}\n${document.extractedText || "Aucun texte extrait."}`,
      metadata: {
        documentType: document.type,
        issuedAt: document.issuedAt,
        expiresAt: document.expiresAt,
        fileName: document.fileName,
        ...document.metadata,
      },
    }));
  }

  for (const reference of references) {
    chunks.push(...makeChunks({
      companyId: profile.id,
      sourceType: "reference",
      sourceId: reference.id,
      sourceTitle: reference.title,
      body: [
        `Référence projet ${reference.id}: ${reference.title}.`,
        `Client: ${reference.client}. Secteur: ${reference.sector}.`,
        `Description: ${reference.description}.`,
        `Montant HT: ${reference.amountHtMad} MAD. Année de début: ${reference.startYear}. Durée: ${reference.durationMonths} mois.`,
        `Attestation de bonne exécution: ${reference.hasCompletionCertificate ? "oui" : "non"}.`,
        `Mots-clés: ${(reference.keywords ?? []).join(", ")}.`,
      ].join(" "),
      metadata: {
        client: reference.client,
        sector: reference.sector,
        amountHtMad: reference.amountHtMad,
        startYear: reference.startYear,
        durationMonths: reference.durationMonths,
        hasCompletionCertificate: reference.hasCompletionCertificate,
      },
    }));
  }

  for (const member of team) {
    chunks.push(...makeChunks({
      companyId: profile.id,
      sourceType: "team_member",
      sourceId: member.id,
      sourceTitle: `${member.initials} — ${member.role}`,
      body: [
        `Membre d'équipe ${member.id}. Initiales: ${member.initials}. Poste: ${member.role}.`,
        `Expérience: ${member.yearsExperience} années. Diplôme: ${member.degree}.`,
        `Certifications: ${(member.certifications ?? []).join(", ") || "aucune déclarée"}.`,
        `Langues: ${(member.languages ?? []).join(", ") || "non renseignées"}.`,
      ].join(" "),
      metadata: {
        role: member.role,
        yearsExperience: member.yearsExperience,
        degree: member.degree,
        certifications: member.certifications ?? [],
      },
    }));
  }

  return chunks;
}
