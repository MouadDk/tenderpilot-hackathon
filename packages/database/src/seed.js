import { readdir, readFile } from "node:fs/promises";
import { basename, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  CompanyDocumentSchema,
  CompanyProfileSchema,
  ReferenceProjectSchema,
  TeamMemberSchema,
} from "@tenderpilot/contracts";
import { extractPagesFromPdf } from "@tenderpilot/document-processing";
import { closePool, getPool } from "./client.js";
import { migrate } from "./migrate.js";
import {
  getCompanyProfile,
  upsertCompanyDocuments,
  upsertCompanyProfile,
  upsertReferenceProjects,
  upsertTeamMembers,
} from "./repositories/company.js";

const workspaceRoot = fileURLToPath(new URL("../../../", import.meta.url));

/**
 * Maps French word numbers to integer months.
 */
export function parseDurationMonths(text) {
  const match = text.match(/(?:valable|validit[ée]).*?([a-zA-Z0-9]+)\s+mois/i);
  if (!match) return null;
  const word = match[1].toLowerCase();
  const wordMap = {
    "1": 1,
    "un": 1,
    "2": 2,
    "deux": 2,
    "3": 3,
    "trois": 3,
    "6": 6,
    "six": 6,
    "12": 12,
    "douze": 12,
  };
  if (word in wordMap) return wordMap[word];
  const parsed = Number.parseInt(word, 10);
  return Number.isNaN(parsed) ? null : parsed;
}

/**
 * Extracts the issue and expiry dates declared in an official document.
 * The expiry is either read directly or derived from the stated validity period.
 */
export function parseDocumentDates(text) {
  let issuedAt;
  let expiresAt;
  const dateMatch =
    text.match(/(?:délivrée?|fait|établie?)\s+(?:(?:à|a)\s+[a-zA-Z\s]+)?(?:,\s*)?le\s+(\d{2})\/(\d{2})\/(\d{4})/i) ||
    text.match(/(\d{2})\/(\d{2})\/(\d{4})/);

  if (!dateMatch) return { issuedAt, expiresAt };

  const [, day, month, year] = dateMatch;
  issuedAt = `${year}-${month}-${day}`;
  const expiryMatch = text.match(/(?:expire\s+le|valable\s+jusqu['’]au)\s+(\d{2})\/(\d{2})\/(\d{4})/i);
  if (expiryMatch) {
    const [, expDay, expMonth, expYear] = expiryMatch;
    expiresAt = `${expYear}-${expMonth}-${expDay}`;
  } else {
    const monthsValid = parseDurationMonths(text);
    if (monthsValid) {
      const expiry = new Date(Date.UTC(Number(year), Number(month) - 1 + monthsValid, Number(day)));
      expiresAt = expiry.toISOString().slice(0, 10);
    }
  }

  return { issuedAt, expiresAt };
}

/**
 * Infers official document type from extracted PDF content or filename.
 */
function inferDocumentType(fileName, text) {
  const lower = (fileName + " " + text).toLowerCase();
  if (lower.includes("fiscal")) return "tax_certificate";
  if (lower.includes("cnss")) return "social_security_certificate";
  if (lower.includes("registre de commerce") || lower.includes("certificat-rc")) return "commercial_register";
  if (lower.includes("assurance") || lower.includes("responsabilité civile")) return "professional_insurance";
  if (lower.includes("honneur")) return "declaration_on_honour";
  return "other";
}

/**
 * Dynamically parses an attestation PDF file without any hardcoded dates or mock values.
 */
async function parseAttestationPdf(filePath, workspacePath) {
  const absolutePath = resolve(workspacePath, filePath);
  const fileName = basename(filePath);
  const id = `DOC-${fileName.replace(/\.pdf$/i, "").toUpperCase()}`;

  let extractedText = "";
  try {
    const pages = await extractPagesFromPdf(absolutePath);
    extractedText = pages.map((p) => p.text).join("\n").trim();
  } catch (err) {
    console.warn(`[Warning] Could not extract text from ${fileName}: ${err.message}`);
  }

  const { issuedAt, expiresAt } = parseDocumentDates(extractedText);

  // Extract title directly from first line of text
  const firstLine = extractedText.split("\n")[0]?.trim();
  const title = firstLine && firstLine.length < 100 ? firstLine : fileName.replace(/\.pdf$/i, "");
  const type = inferDocumentType(fileName, extractedText);

  // Extract coverage if stated in the real text
  const metadata = { relativeFilePath: filePath };
  const coverageMatch = extractedText.match(/jusqu['’]à\s+([\d\s]+)\s+MAD/i);
  if (coverageMatch) {
    metadata.coverageMad = Number(coverageMatch[1].replace(/\s+/g, ""));
  }

  return CompanyDocumentSchema.parse({
    id,
    type,
    title,
    fileName,
    status: extractedText && issuedAt && expiresAt ? "available" : "needs_review",
    issuedAt,
    expiresAt,
    extractedText,
    metadata,
  });
}

/**
 * Dynamically parses a past proposal PDF file for RAG memory.
 */
async function parsePastProposalPdf(filePath, workspacePath) {
  const absolutePath = resolve(workspacePath, filePath);
  const fileName = basename(filePath);
  const id = `PROP-${fileName.replace(/\.pdf$/i, "").toUpperCase()}`;

  let extractedText = "";
  try {
    const pages = await extractPagesFromPdf(absolutePath);
    extractedText = pages.map((p) => p.text).join("\n").trim();
  } catch (err) {
    console.warn(`[Warning] Could not extract text from ${fileName}: ${err.message}`);
  }

  const firstLine = extractedText.split("\n")[0]?.trim() || "Mémoire Technique";

  return CompanyDocumentSchema.parse({
    id,
    type: "other",
    title: firstLine,
    fileName,
    status: extractedText ? "available" : "needs_review",
    extractedText,
    metadata: {
      relativeFilePath: filePath,
      kind: "past_proposal",
    },
  });
}

export async function seedCompanyData(pool = getPool()) {
  console.log("Applying any pending database migrations...");
  await migrate(pool);

  // 1. Read company profile JSON provided by hackathon
  const profileJsonPath = resolve(workspaceRoot, "data/organizer/dataset/profil-entreprise.json");
  console.log(`Reading dataset file: data/organizer/dataset/profil-entreprise.json`);
  const rawContent = await readFile(profileJsonPath, "utf8");
  const data = JSON.parse(rawContent);

  // 2. Dynamically discover and parse official attestations from data/organizer/dataset/attestations/
  const attestationsDir = resolve(workspaceRoot, "data/organizer/dataset/attestations");
  const attestationFiles = (await readdir(attestationsDir)).filter((f) => f.endsWith(".pdf"));
  console.log(`Discovered ${attestationFiles.length} attestation PDF files in attestations/`);

  const attestationDocs = await Promise.all(
    attestationFiles.map((file) =>
      parseAttestationPdf(`data/organizer/dataset/attestations/${file}`, workspaceRoot),
    ),
  );

  for (const doc of attestationDocs) {
    console.log(`  📄 [${doc.id}] ${doc.title} -> Issued: ${doc.issuedAt || "N/A"}, Expires: ${doc.expiresAt || "N/A"}`);
  }

  // 3. Dynamically discover and parse past proposals from data/organizer/dataset/offres-passees/
  const proposalsDir = resolve(workspaceRoot, "data/organizer/dataset/offres-passees");
  const proposalFiles = (await readdir(proposalsDir)).filter((f) => f.endsWith(".pdf"));
  console.log(`Discovered ${proposalFiles.length} past proposal PDF files in offres-passees/`);

  const proposalDocs = await Promise.all(
    proposalFiles.map((file) =>
      parsePastProposalPdf(`data/organizer/dataset/offres-passees/${file}`, workspaceRoot),
    ),
  );

  for (const doc of proposalDocs) {
    console.log(`  📑 [${doc.id}] ${doc.title} (${doc.extractedText.length} characters)`);
  }

  const allDocuments = [...attestationDocs, ...proposalDocs];

  // 4. Map references 100% from dataset
  console.log(`Mapping ${data.references.length} project references directly from dataset...`);
  const references = data.references.map((ref) =>
    ReferenceProjectSchema.parse({
      id: ref.id,
      client: ref.client,
      sector: ref.secteur,
      title: ref.objet,
      description: ref.objet,
      amountHtMad: Number(ref.montant_ht_mad),
      startYear: Number(ref.annee_debut),
      durationMonths: Number(ref.duree_mois),
      hasCompletionCertificate: Boolean(ref.attestation_bonne_execution),
      keywords: [ref.secteur],
    }),
  );

  // 5. Map team members 100% from dataset
  console.log(`Mapping ${data.equipe.length} team members directly from dataset...`);
  const teamMembers = data.equipe.map((m) =>
    TeamMemberSchema.parse({
      id: m.id,
      initials: m.initiales,
      role: m.poste,
      yearsExperience: Number(m.annees_experience),
      degree: m.diplome,
      certifications: m.certifications || [],
      languages: m.langues || [],
    }),
  );

  // 6. Map Company Profile using the company's official ICE as primary ID
  const companyProfile = CompanyProfileSchema.parse({
    id: data.ice, // Uses the official Moroccan ICE number from the dataset
    legalName: data.raison_sociale,
    legalForm: data.forme_juridique,
    identifiers: {
      ice: data.ice,
      rc: data.rc,
      if_fiscal: data.if_fiscal,
      cnss: data.cnss,
    },
    headquarters: data.siege,
    establishedYear: Number(data.creation),
    employeeCount: Number(data.effectif),
    annualRevenueHtMad: data.chiffre_affaires_ht_mad,
    certifications: data.certifications,
    sectors: data.secteurs_couverts,
    documentIds: allDocuments.map((d) => d.id),
    referenceIds: references.map((r) => r.id),
    teamMemberIds: teamMembers.map((t) => t.id),
  });

  // 7. Persist in PostgreSQL
  console.log("\nPersisting all company assets in PostgreSQL...");
  await upsertCompanyDocuments(allDocuments, pool);
  console.log(`✓ Stored ${allDocuments.length} company documents (attestations + past proposals)`);

  await upsertReferenceProjects(references, pool);
  console.log(`✓ Stored ${references.length} project references`);

  await upsertTeamMembers(teamMembers, pool);
  console.log(`✓ Stored ${teamMembers.length} team members`);

  const savedProfile = await upsertCompanyProfile(companyProfile, pool);
  console.log(`✓ Stored company profile: ${savedProfile.legalName} (ICE: ${savedProfile.id})`);

  console.log("\n=======================================================");
  console.log("🎉 Company source data seeded directly from data files!");
  console.log("=======================================================\n");

  return {
    profile: savedProfile,
    documentsCount: allDocuments.length,
    referencesCount: references.length,
    teamMembersCount: teamMembers.length,
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const pool = getPool();
  try {
    // The profile is entered once: a restart must never overwrite what the user edited.
    await migrate(pool);
    const existing = await getCompanyProfile(pool);
    if (existing && process.env.SEED_FORCE !== "1") {
      console.log(`Company profile already present (${existing.legalName}): initial import skipped. Set SEED_FORCE=1 to re-import the dataset.`);
    } else {
      await seedCompanyData(pool);
    }
  } catch (err) {
    console.error("Failed to seed company data:", err);
    process.exit(1);
  } finally {
    await closePool();
  }
}
