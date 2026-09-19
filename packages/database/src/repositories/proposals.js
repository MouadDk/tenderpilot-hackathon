import { getPool } from "../client.js";

function mapProposal(row) {
  if (!row) return null;
  return {
    id: row.id,
    tenderId: row.tender_id,
    qualificationId: row.qualification_id ?? undefined,
    title: row.title,
    status: row.status,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

function mapSection(row) {
  if (!row) return null;
  return {
    id: row.id,
    proposalId: row.proposal_id,
    sectionKey: row.section_key,
    title: row.title,
    order: row.position,
    content: row.content,
    status: row.status,
    requirementIds: row.requirement_ids ?? [],
    evidenceSources: row.evidence_sources ?? [],
    paragraphSources: row.paragraph_sources ?? [],
    missingItems: row.missing_items ?? [],
    warnings: row.warnings ?? [],
    lastEditedBy: row.last_edited_by,
    version: row.version,
    updatedAt: row.updated_at.toISOString(),
  };
}

function mapRevision(row) {
  return {
    id: row.id,
    proposalSectionId: row.proposal_section_id,
    previousContent: row.previous_content,
    revisedContent: row.revised_content,
    instruction: row.instruction ?? undefined,
    createdAt: row.created_at.toISOString(),
  };
}

function mapWriterRun(row) {
  if (!row) return null;
  return {
    id: row.id,
    tenderId: row.tender_id,
    proposalId: row.proposal_id ?? undefined,
    status: row.status,
    model: row.model,
    promptVersion: row.prompt_version,
    sectionsTotal: row.sections_total,
    sectionsGenerated: row.sections_generated,
    sectionsProtected: row.sections_protected,
    warnings: row.warnings ?? [],
    errorMessage: row.error_message ?? undefined,
    startedAt: row.started_at?.toISOString(),
    completedAt: row.completed_at?.toISOString(),
    createdAt: row.created_at.toISOString(),
  };
}

export async function upsertProposal({ id, tenderId, qualificationId, title }, pool = getPool()) {
  const result = await pool.query(
    `INSERT INTO proposals (id, tender_id, qualification_id, title, status)
     VALUES ($1, $2, $3, $4, 'draft')
     ON CONFLICT (tender_id) DO UPDATE SET
       qualification_id = EXCLUDED.qualification_id,
       title = EXCLUDED.title,
       updated_at = NOW()
     RETURNING *`,
    [id, tenderId, qualificationId ?? null, title],
  );
  return mapProposal(result.rows[0]);
}

export async function findProposalByTender(tenderId, pool = getPool()) {
  const result = await pool.query("SELECT * FROM proposals WHERE tender_id = $1", [tenderId]);
  return mapProposal(result.rows[0]);
}

export async function listProposalSections(proposalId, pool = getPool()) {
  const result = await pool.query(
    "SELECT * FROM proposal_sections WHERE proposal_id = $1 ORDER BY position",
    [proposalId],
  );
  return result.rows.map(mapSection);
}

export async function findProposalSection(sectionId, pool = getPool()) {
  const result = await pool.query("SELECT * FROM proposal_sections WHERE id = $1", [sectionId]);
  return mapSection(result.rows[0]);
}

/**
 * Stores an agent draft. A section last edited by a human or already approved is
 * never overwritten: the update is skipped in SQL and `protected` is returned.
 */
export async function saveAgentSection(section, pool = getPool()) {
  const result = await pool.query(
    `INSERT INTO proposal_sections (
       id, proposal_id, section_key, title, position, content, status,
       requirement_ids, evidence_sources, missing_items, warnings, last_edited_by, paragraph_sources
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9::jsonb, $10::jsonb, $11::jsonb, 'agent', $12::jsonb)
     ON CONFLICT (proposal_id, section_key) DO UPDATE SET
       title = EXCLUDED.title,
       position = EXCLUDED.position,
       content = EXCLUDED.content,
       status = EXCLUDED.status,
       requirement_ids = EXCLUDED.requirement_ids,
       evidence_sources = EXCLUDED.evidence_sources,
       paragraph_sources = EXCLUDED.paragraph_sources,
       missing_items = EXCLUDED.missing_items,
       warnings = EXCLUDED.warnings,
       last_edited_by = 'agent',
       version = proposal_sections.version + 1,
       updated_at = NOW()
     WHERE proposal_sections.last_edited_by = 'agent'
       AND proposal_sections.status <> 'approved'
     RETURNING *`,
    [
      section.id,
      section.proposalId,
      section.sectionKey,
      section.title,
      section.order,
      section.content,
      section.status,
      JSON.stringify(section.requirementIds ?? []),
      JSON.stringify(section.evidenceSources ?? []),
      JSON.stringify(section.missingItems ?? []),
      JSON.stringify(section.warnings ?? []),
      JSON.stringify(section.paragraphSources ?? []),
    ],
  );
  if (result.rowCount) return { section: mapSection(result.rows[0]), protected: false };
  const existing = await pool.query(
    "SELECT * FROM proposal_sections WHERE proposal_id = $1 AND section_key = $2",
    [section.proposalId, section.sectionKey],
  );
  return { section: mapSection(existing.rows[0]), protected: true };
}

/**
 * Replaces a section after an explicit regeneration requested by a human. The previous
 * text is kept in human_revisions so a human-written version is never lost.
 */
export async function replaceSectionAfterRegeneration(sectionId, section, instruction, pool = getPool()) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const current = await client.query("SELECT * FROM proposal_sections WHERE id = $1 FOR UPDATE", [sectionId]);
    if (!current.rowCount) {
      await client.query("ROLLBACK");
      return null;
    }
    if (current.rows[0].status === "approved") {
      await client.query("ROLLBACK");
      throw Object.assign(new Error("An approved section must be reopened before regeneration"), { statusCode: 409 });
    }
    await client.query(
      `INSERT INTO human_revisions (id, proposal_section_id, previous_content, revised_content, instruction)
       VALUES ($1, $2, $3, $4, $5)`,
      [section.revisionId, sectionId, current.rows[0].content, section.content, `Régénération demandée: ${instruction || "sans consigne"}`],
    );
    const updated = await client.query(
      `UPDATE proposal_sections SET
         content = $2, status = $3, requirement_ids = $4::jsonb, evidence_sources = $5::jsonb,
         missing_items = $6::jsonb, warnings = $7::jsonb, paragraph_sources = $8::jsonb, last_edited_by = 'agent',
         version = version + 1, updated_at = NOW()
       WHERE id = $1 RETURNING *`,
      [
        sectionId,
        section.content,
        section.status,
        JSON.stringify(section.requirementIds ?? []),
        JSON.stringify(section.evidenceSources ?? []),
        JSON.stringify(section.missingItems ?? []),
        JSON.stringify(section.warnings ?? []),
        JSON.stringify(section.paragraphSources ?? []),
      ],
    );
    await client.query("COMMIT");
    return mapSection(updated.rows[0]);
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

export async function saveHumanSectionEdit({ revisionId, sectionId, content, instruction, missingItems = [] }, pool = getPool()) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const current = await client.query("SELECT * FROM proposal_sections WHERE id = $1 FOR UPDATE", [sectionId]);
    if (!current.rowCount) {
      await client.query("ROLLBACK");
      return null;
    }
    await client.query(
      `INSERT INTO human_revisions (id, proposal_section_id, previous_content, revised_content, instruction)
       VALUES ($1, $2, $3, $4, $5)`,
      [revisionId, sectionId, current.rows[0].content, content, instruction ?? null],
    );
    const updated = await client.query(
      `UPDATE proposal_sections SET
         content = $2, status = 'needs_review', last_edited_by = 'human',
         missing_items = $3::jsonb, warnings = '[]'::jsonb, paragraph_sources = '[]'::jsonb,
         version = version + 1, updated_at = NOW()
       WHERE id = $1 RETURNING *`,
      [sectionId, content, JSON.stringify(missingItems)],
    );
    await client.query("COMMIT");
    return mapSection(updated.rows[0]);
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

export async function setSectionStatus(sectionId, status, pool = getPool()) {
  const result = await pool.query(
    "UPDATE proposal_sections SET status = $2, updated_at = NOW() WHERE id = $1 RETURNING *",
    [sectionId, status],
  );
  return mapSection(result.rows[0]);
}

export async function listHumanRevisions(proposalId, pool = getPool()) {
  const result = await pool.query(
    `SELECT revision.* FROM human_revisions AS revision
     JOIN proposal_sections AS section ON section.id = revision.proposal_section_id
     WHERE section.proposal_id = $1
     ORDER BY revision.created_at`,
    [proposalId],
  );
  return result.rows.map(mapRevision);
}

export async function createWriterRun(input, pool = getPool()) {
  const result = await pool.query(
    `INSERT INTO writer_runs (id, tender_id, proposal_id, status, model, prompt_version, started_at)
     VALUES ($1, $2, $3, 'running', $4, $5, NOW()) RETURNING *`,
    [input.id, input.tenderId, input.proposalId ?? null, input.model, input.promptVersion],
  );
  return mapWriterRun(result.rows[0]);
}

export async function completeWriterRun(id, values, pool = getPool()) {
  const result = await pool.query(
    `UPDATE writer_runs SET
       proposal_id = COALESCE($2, proposal_id), status = $3, sections_total = $4,
       sections_generated = $5, sections_protected = $6, warnings = $7::jsonb,
       error_message = $8, completed_at = NOW()
     WHERE id = $1 RETURNING *`,
    [
      id,
      values.proposalId ?? null,
      values.status,
      values.sectionsTotal ?? 0,
      values.sectionsGenerated ?? 0,
      values.sectionsProtected ?? 0,
      JSON.stringify(values.warnings ?? []),
      values.errorMessage ?? null,
    ],
  );
  return mapWriterRun(result.rows[0]);
}

export async function findLatestWriterRun(tenderId, pool = getPool()) {
  const result = await pool.query(
    "SELECT * FROM writer_runs WHERE tender_id = $1 ORDER BY created_at DESC LIMIT 1",
    [tenderId],
  );
  return mapWriterRun(result.rows[0]);
}

function mapFinalVersion(row) {
  if (!row) return null;
  return {
    id: row.id,
    proposalId: row.proposal_id,
    tenderId: row.tender_id,
    version: row.version,
    fileName: row.file_name,
    approvedAt: row.approved_at.toISOString(),
    ...(row.docx ? { docx: row.docx } : {}),
  };
}

/** Freezes a validated mémoire as the next final version (v1, v2, …). */
export async function saveProposalFinalVersion({ id, proposalId, tenderId, fileName, docx }, pool = getPool()) {
  const result = await pool.query(
    `INSERT INTO proposal_final_versions (id, proposal_id, tender_id, version, file_name, docx)
     VALUES ($1, $2, $3, (SELECT COALESCE(MAX(version), 0) + 1 FROM proposal_final_versions WHERE proposal_id = $2), $4, $5)
     RETURNING id, proposal_id, tender_id, version, file_name, approved_at`,
    [id, proposalId, tenderId, fileName, docx],
  );
  return mapFinalVersion(result.rows[0]);
}

/** Latest frozen final version of a tender's mémoire; the file itself only when asked. */
export async function findLatestProposalFinalVersion(tenderId, { withFile = false } = {}, pool = getPool()) {
  const result = await pool.query(
    `SELECT id, proposal_id, tender_id, version, file_name, approved_at${withFile ? ", docx" : ""}
     FROM proposal_final_versions WHERE tender_id = $1 ORDER BY version DESC LIMIT 1`,
    [tenderId],
  );
  return mapFinalVersion(result.rows[0]);
}
