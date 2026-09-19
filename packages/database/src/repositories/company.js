import { getPool } from "../client.js";

export function formatDateOnly(value) {
  if (!value) return undefined;
  if (typeof value === "string") return value.slice(0, 10);
  const year = value.getFullYear();
  const month = String(value.getMonth() + 1).padStart(2, "0");
  const day = String(value.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function mapCompanyProfile(row) {
  if (!row) return null;
  return {
    id: row.id,
    legalName: row.legal_name,
    legalForm: row.legal_form,
    identifiers: row.identifiers ?? {},
    headquarters: row.headquarters,
    establishedYear: row.established_year,
    employeeCount: row.employee_count,
    annualRevenueHtMad: row.annual_revenue_ht_mad ?? {},
    certifications: row.certifications ?? [],
    sectors: row.sectors ?? [],
    documentIds: row.document_ids ?? [],
    referenceIds: row.reference_ids ?? [],
    teamMemberIds: row.team_member_ids ?? [],
    createdAt: row.created_at?.toISOString(),
    updatedAt: row.updated_at?.toISOString(),
  };
}

function mapCompanyDocument(row) {
  return {
    id: row.id,
    type: row.type,
    title: row.title,
    fileName: row.file_name,
    filePath: row.file_path,
    status: row.status,
    issuedAt: formatDateOnly(row.issued_at),
    expiresAt: formatDateOnly(row.expires_at),
    extractedText: row.extracted_text ?? undefined,
    metadata: row.metadata ?? {},
    createdAt: row.created_at?.toISOString(),
  };
}

function mapReferenceProject(row) {
  return {
    id: row.id,
    client: row.client,
    sector: row.sector,
    title: row.title,
    description: row.description ?? "",
    amountHtMad: Number(row.amount_ht_mad),
    startYear: row.start_year,
    durationMonths: row.duration_months,
    hasCompletionCertificate: row.has_completion_certificate,
    keywords: row.keywords ?? [],
    createdAt: row.created_at?.toISOString(),
  };
}

function mapTeamMember(row) {
  return {
    id: row.id,
    initials: row.initials,
    role: row.role,
    yearsExperience: row.years_experience,
    degree: row.degree,
    certifications: row.certifications ?? [],
    languages: row.languages ?? [],
    createdAt: row.created_at?.toISOString(),
  };
}

export async function upsertCompanyProfile(profile, pool = getPool()) {
  const result = await pool.query(
    `INSERT INTO company_profiles (
      id, legal_name, legal_form, identifiers, headquarters, established_year,
      employee_count, annual_revenue_ht_mad, certifications, sectors,
      document_ids, reference_ids, team_member_ids, updated_at
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, NOW())
    ON CONFLICT (id) DO UPDATE SET
      legal_name = EXCLUDED.legal_name,
      legal_form = EXCLUDED.legal_form,
      identifiers = EXCLUDED.identifiers,
      headquarters = EXCLUDED.headquarters,
      established_year = EXCLUDED.established_year,
      employee_count = EXCLUDED.employee_count,
      annual_revenue_ht_mad = EXCLUDED.annual_revenue_ht_mad,
      certifications = EXCLUDED.certifications,
      sectors = EXCLUDED.sectors,
      document_ids = EXCLUDED.document_ids,
      reference_ids = EXCLUDED.reference_ids,
      team_member_ids = EXCLUDED.team_member_ids,
      updated_at = NOW()
    RETURNING *`,
    [
      profile.id,
      profile.legalName,
      profile.legalForm,
      JSON.stringify(profile.identifiers ?? {}),
      profile.headquarters,
      profile.establishedYear,
      profile.employeeCount,
      JSON.stringify(profile.annualRevenueHtMad ?? {}),
      JSON.stringify(profile.certifications ?? []),
      JSON.stringify(profile.sectors ?? []),
      JSON.stringify(profile.documentIds ?? []),
      JSON.stringify(profile.referenceIds ?? []),
      JSON.stringify(profile.teamMemberIds ?? []),
    ],
  );
  return mapCompanyProfile(result.rows[0]);
}

export async function getCompanyProfile(pool = getPool()) {
  const result = await pool.query("SELECT * FROM company_profiles LIMIT 1");
  return result.rows[0] ? mapCompanyProfile(result.rows[0]) : null;
}

export async function upsertCompanyDocuments(docs, pool = getPool()) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    for (const doc of docs) {
      await client.query(
        `INSERT INTO company_documents (
          id, type, title, file_name, file_path, status, issued_at, expires_at, extracted_text, metadata
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
        ON CONFLICT (id) DO UPDATE SET
          type = EXCLUDED.type,
          title = EXCLUDED.title,
          file_name = EXCLUDED.file_name,
          file_path = EXCLUDED.file_path,
          status = EXCLUDED.status,
          issued_at = EXCLUDED.issued_at,
          expires_at = EXCLUDED.expires_at,
          extracted_text = EXCLUDED.extracted_text,
          metadata = EXCLUDED.metadata`,
        [
          doc.id,
          doc.type,
          doc.title,
          doc.fileName,
          doc.filePath ?? doc.metadata?.relativeFilePath ?? null,
          doc.status ?? "available",
          doc.issuedAt ?? null,
          doc.expiresAt ?? null,
          doc.extractedText ?? null,
          JSON.stringify(doc.metadata ?? {}),
        ],
      );
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function listCompanyDocuments(pool = getPool()) {
  const result = await pool.query("SELECT * FROM company_documents ORDER BY type, title");
  return result.rows.map(mapCompanyDocument);
}

export async function upsertReferenceProjects(projects, pool = getPool()) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    for (const p of projects) {
      await client.query(
        `INSERT INTO reference_projects (
          id, client, sector, title, description, amount_ht_mad, start_year,
          duration_months, has_completion_certificate, keywords
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
        ON CONFLICT (id) DO UPDATE SET
          client = EXCLUDED.client,
          sector = EXCLUDED.sector,
          title = EXCLUDED.title,
          description = EXCLUDED.description,
          amount_ht_mad = EXCLUDED.amount_ht_mad,
          start_year = EXCLUDED.start_year,
          duration_months = EXCLUDED.duration_months,
          has_completion_certificate = EXCLUDED.has_completion_certificate,
          keywords = EXCLUDED.keywords`,
        [
          p.id,
          p.client,
          p.sector,
          p.title,
          p.description ?? "",
          p.amountHtMad,
          p.startYear,
          p.durationMonths,
          p.hasCompletionCertificate,
          JSON.stringify(p.keywords ?? []),
        ],
      );
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function listReferenceProjects(pool = getPool()) {
  const result = await pool.query("SELECT * FROM reference_projects ORDER BY id");
  return result.rows.map(mapReferenceProject);
}

export async function upsertTeamMembers(members, pool = getPool()) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    for (const m of members) {
      await client.query(
        `INSERT INTO team_members (
          id, initials, role, years_experience, degree, certifications, languages
        ) VALUES ($1, $2, $3, $4, $5, $6, $7)
        ON CONFLICT (id) DO UPDATE SET
          initials = EXCLUDED.initials,
          role = EXCLUDED.role,
          years_experience = EXCLUDED.years_experience,
          degree = EXCLUDED.degree,
          certifications = EXCLUDED.certifications,
          languages = EXCLUDED.languages`,
        [
          m.id,
          m.initials,
          m.role,
          m.yearsExperience,
          m.degree,
          JSON.stringify(m.certifications ?? []),
          JSON.stringify(m.languages ?? []),
        ],
      );
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function listTeamMembers(pool = getPool()) {
  const result = await pool.query("SELECT * FROM team_members ORDER BY id");
  return result.rows.map(mapTeamMember);
}

export async function deleteReferenceProject(id, pool = getPool()) {
  const result = await pool.query("DELETE FROM reference_projects WHERE id = $1", [id]);
  return result.rowCount > 0;
}

export async function deleteTeamMember(id, pool = getPool()) {
  const result = await pool.query("DELETE FROM team_members WHERE id = $1", [id]);
  return result.rowCount > 0;
}

export async function deleteCompanyDocument(id, pool = getPool()) {
  const result = await pool.query("DELETE FROM company_documents WHERE id = $1", [id]);
  return result.rowCount > 0;
}
