import { randomUUID } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdir, unlink } from "node:fs/promises";
import { resolve } from "node:path";
import { pipeline } from "node:stream/promises";
import {
  CompanyProfileSchema,
  ReferenceProjectSchema,
  TeamMemberSchema,
} from "@tenderpilot/contracts";
import {
  deleteCompanyDocument,
  deleteReferenceProject,
  deleteTeamMember,
  getCompanyProfile,
  listCompanyDocuments,
  listReferenceProjects,
  listTeamMembers,
  upsertCompanyDocuments,
  upsertCompanyProfile,
  upsertReferenceProjects,
  upsertTeamMembers,
} from "@tenderpilot/database";
import { extractPagesFromPdf } from "@tenderpilot/document-processing";
import { httpError } from "./queue-jobs.js";

const PROFILE_FIELDS = ["legalName", "legalForm", "headquarters", "establishedYear", "employeeCount", "annualRevenueHtMad", "certifications", "sectors"];
const DATED_DOCUMENT_TYPES = new Set(["tax_certificate", "social_security_certificate", "commercial_register", "professional_insurance"]);

function validation(error) {
  const issue = error.issues?.[0];
  return httpError(400, issue ? `Champ « ${issue.path.join(".")} » invalide : ${issue.message}` : "Données invalides.");
}

function parse(schema, value) {
  const result = schema.safeParse(value);
  if (!result.success) throw validation(result.error);
  return result.data;
}

/** "REF-24" → next free "REF-25". */
function nextId(prefix, existing) {
  const highest = existing
    .map((item) => Number(item.id.replace(`${prefix}-`, "")))
    .filter(Number.isFinite)
    .reduce((max, value) => Math.max(max, value), 0);
  return `${prefix}-${String(highest + 1).padStart(2, "0")}`;
}

function withoutTimestamps({ createdAt, updatedAt, ...rest }) {
  return rest;
}

/**
 * The company profile is entered once and reused for every tender: identity, revenue,
 * certifications, references, CVs, attestations and past proposals. After each change the
 * knowledge base the Qualifier and Writer search is re-indexed (only changed chunks).
 */
export function createCompanyService({ pool, workspaceRoot = process.cwd(), reindex = async () => null }) {
  async function afterChange() {
    try {
      return await reindex();
    } catch (error) {
      return { warning: `Profil enregistré, mais la base de connaissances n'a pas pu être réindexée : ${error.message}` };
    }
  }

  async function syncProfileIds() {
    const [profile, documents, references, team] = await Promise.all([
      getCompanyProfile(pool),
      listCompanyDocuments(pool),
      listReferenceProjects(pool),
      listTeamMembers(pool),
    ]);
    if (!profile) return;
    await upsertCompanyProfile(parse(CompanyProfileSchema, {
      ...withoutTimestamps(profile),
      documentIds: documents.map((item) => item.id),
      referenceIds: references.map((item) => item.id),
      teamMemberIds: team.map((item) => item.id),
    }), pool);
  }

  return {
    getProfile() {
      return getCompanyProfile(pool);
    },
    getDocuments() {
      return listCompanyDocuments(pool);
    },
    getReferences() {
      return listReferenceProjects(pool);
    },
    getTeam() {
      return listTeamMembers(pool);
    },
    async getCompleteData() {
      const [profile, documents, references, team] = await Promise.all([
        getCompanyProfile(pool),
        listCompanyDocuments(pool),
        listReferenceProjects(pool),
        listTeamMembers(pool),
      ]);
      return { profile, documents, references, team };
    },

    async updateProfile(patch) {
      const current = await getCompanyProfile(pool);
      if (!current) throw httpError(404, "Aucun profil entreprise n'est encore enregistré.");
      const changes = Object.fromEntries(Object.entries(patch ?? {}).filter(([key]) => PROFILE_FIELDS.includes(key)));
      const profile = await upsertCompanyProfile(parse(CompanyProfileSchema, { ...withoutTimestamps(current), ...changes }), pool);
      return { profile, index: await afterChange() };
    },

    async saveReference(input, id) {
      const references = await listReferenceProjects(pool);
      if (id && !references.some((item) => item.id === id)) throw httpError(404, "Référence introuvable.");
      const reference = parse(ReferenceProjectSchema, { ...input, id: id ?? nextId("REF", references) });
      await upsertReferenceProjects([reference], pool);
      await syncProfileIds();
      return { reference, index: await afterChange() };
    },

    async deleteReference(id) {
      if (!(await deleteReferenceProject(id, pool))) throw httpError(404, "Référence introuvable.");
      await syncProfileIds();
      return { deleted: id, index: await afterChange() };
    },

    async saveTeamMember(input, id) {
      const team = await listTeamMembers(pool);
      if (id && !team.some((item) => item.id === id)) throw httpError(404, "CV introuvable.");
      const member = parse(TeamMemberSchema, { ...input, id: id ?? nextId("CV", team) });
      await upsertTeamMembers([member], pool);
      await syncProfileIds();
      return { member, index: await afterChange() };
    },

    async deleteTeamMember(id) {
      if (!(await deleteTeamMember(id, pool))) throw httpError(404, "CV introuvable.");
      await syncProfileIds();
      return { deleted: id, index: await afterChange() };
    },

    /** Attestations: the validity dates the Qualifier checks against each tender deadline. */
    async updateDocumentDates(id, { issuedAt, expiresAt }) {
      const document = (await listCompanyDocuments(pool)).find((item) => item.id === id);
      if (!document) throw httpError(404, "Pièce introuvable.");
      if (!DATED_DOCUMENT_TYPES.has(document.type)) throw httpError(400, "Seules les attestations ont des dates de validité.");
      const isoDate = /^\d{4}-\d{2}-\d{2}$/;
      if (!isoDate.test(issuedAt ?? "") || !isoDate.test(expiresAt ?? "")) throw httpError(400, "Dates attendues au format AAAA-MM-JJ.");
      if (expiresAt < issuedAt) throw httpError(400, "La date d'expiration précède la date de délivrance.");
      await upsertCompanyDocuments([{ ...document, issuedAt, expiresAt, status: "available" }], pool);
      return { document: (await listCompanyDocuments(pool)).find((item) => item.id === id), index: await afterChange() };
    },

    /** A past proposal becomes material the Writer can cite (its text is indexed). */
    async addPastProposal(part) {
      if (!part) throw httpError(400, "Aucun fichier reçu : choisissez un mémoire technique au format PDF.");
      if (part.mimetype !== "application/pdf") {
        part.file.resume();
        throw httpError(415, "Seuls les fichiers PDF sont acceptés.");
      }
      const id = `PROP-${randomUUID().slice(0, 8).toUpperCase()}`;
      const relativePath = `data/company/past-proposals/${id}.pdf`;
      const absolutePath = resolve(workspaceRoot, relativePath);
      await mkdir(resolve(workspaceRoot, "data/company/past-proposals"), { recursive: true });
      try {
        await pipeline(part.file, createWriteStream(absolutePath, { flags: "wx" }));
        if (part.file.truncated) throw httpError(413, "Le fichier dépasse la taille maximale de 50 Mo.");
        const pages = await extractPagesFromPdf(absolutePath);
        const extractedText = pages.map((page) => page.text).join("\n").trim();
        if (extractedText.length < 200) {
          throw httpError(422, "Ce PDF ne contient pas de texte lisible (scan ?) : exportez le mémoire en PDF texte pour qu'il puisse être cité.");
        }
        const firstLine = extractedText.split("\n").find((line) => line.trim().length > 10)?.trim() ?? "Mémoire technique";
        const document = {
          id,
          type: "other",
          title: firstLine.slice(0, 180),
          fileName: part.filename || `${id}.pdf`,
          filePath: relativePath,
          status: "available",
          extractedText,
          metadata: { relativeFilePath: relativePath, kind: "past_proposal", pages: pages.length },
        };
        await upsertCompanyDocuments([document], pool);
        await syncProfileIds();
        return { document: withoutTimestamps(document), index: await afterChange() };
      } catch (error) {
        await unlink(absolutePath).catch(() => {});
        if (error.statusCode) throw error;
        throw httpError(422, "Le fichier est endommagé ou n'est pas un PDF valide.");
      }
    },

    async deletePastProposal(id) {
      const document = (await listCompanyDocuments(pool)).find((item) => item.id === id);
      if (!document || document.type !== "other") throw httpError(404, "Offre passée introuvable.");
      await deleteCompanyDocument(id, pool);
      await syncProfileIds();
      return { deleted: id, index: await afterChange() };
    },
  };
}
