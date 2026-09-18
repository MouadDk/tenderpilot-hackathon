import { getPool } from "../client.js";

function mapRequirement(row) {
  return {
    id: row.id,
    tenderId: row.tender_id,
    statement: row.statement,
    category: row.category,
    severity: row.severity,
    sourcePage: row.source_page,
    sourceExcerpt: row.source_excerpt,
    confidence: Number(row.confidence),
    reviewNote: row.review_note ?? undefined,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

function mapLlmRun(row) {
  if (!row) return null;
  return {
    id: row.id,
    tenderId: row.tender_id,
    agent: row.agent,
    status: row.status,
    model: row.model,
    promptVersion: row.prompt_version,
    inputPages: row.input_pages ?? [],
    requirementsTotal: row.requirements_total,
    requirementsAccepted: row.requirements_accepted,
    warnings: row.warnings ?? [],
    errorMessage: row.error_message ?? undefined,
    startedAt: row.started_at?.toISOString(),
    completedAt: row.completed_at?.toISOString(),
    createdAt: row.created_at.toISOString(),
  };
}

export async function replaceRequirements(tenderId, requirements, pool = getPool()) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("DELETE FROM qualifications WHERE tender_id = $1", [tenderId]);
    await client.query("DELETE FROM requirements WHERE tender_id = $1", [tenderId]);
    for (const requirement of requirements) {
      await client.query(
        `INSERT INTO requirements (
          id, tender_id, statement, category, severity, source_page,
          source_excerpt, confidence, review_note
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [
          requirement.id,
          tenderId,
          requirement.statement,
          requirement.category,
          requirement.severity,
          requirement.sourcePage,
          requirement.sourceExcerpt,
          requirement.confidence,
          requirement.reviewNote ?? null,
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
  return listRequirements(tenderId, pool);
}

export async function listRequirements(tenderId, pool = getPool()) {
  const result = await pool.query(
    `SELECT * FROM requirements
     WHERE tender_id = $1
     ORDER BY source_page, CASE severity
       WHEN 'eliminatory' THEN 1 WHEN 'mandatory' THEN 2 ELSE 3 END, created_at`,
    [tenderId],
  );
  return result.rows.map(mapRequirement);
}

export async function createLlmRun(input, pool = getPool()) {
  const result = await pool.query(
    `INSERT INTO llm_runs (
      id, tender_id, agent, status, model, prompt_version, input_pages, started_at
    ) VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, NOW())
    RETURNING *`,
    [
      input.id,
      input.tenderId,
      input.agent,
      input.status,
      input.model,
      input.promptVersion,
      JSON.stringify(input.inputPages ?? []),
    ],
  );
  return mapLlmRun(result.rows[0]);
}

export async function completeLlmRun(id, values, pool = getPool()) {
  const result = await pool.query(
    `UPDATE llm_runs
     SET status = $2,
         raw_response = $3::jsonb,
         requirements_total = $4,
         requirements_accepted = $5,
         warnings = $6::jsonb,
         error_message = $7,
         completed_at = NOW()
     WHERE id = $1
     RETURNING *`,
    [
      id,
      values.status,
      JSON.stringify(values.rawResponse ?? []),
      values.requirementsTotal ?? 0,
      values.requirementsAccepted ?? 0,
      JSON.stringify(values.warnings ?? []),
      values.errorMessage ?? null,
    ],
  );
  return mapLlmRun(result.rows[0]);
}

export async function findLatestLlmRun(tenderId, agent = "extractor", pool = getPool()) {
  const result = await pool.query(
    `SELECT * FROM llm_runs
     WHERE tender_id = $1 AND agent = $2
     ORDER BY created_at DESC
     LIMIT 1`,
    [tenderId, agent],
  );
  return mapLlmRun(result.rows[0]);
}
