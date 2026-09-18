import { getPool } from "../client.js";

function mapEvidenceMatch(row) {
  return {
    id: row.id,
    requirementId: row.requirement_id,
    status: row.status,
    sources: row.sources ?? [],
    reason: row.reason,
    confidence: Number(row.confidence),
    matchedValue: row.matched_value ?? undefined,
    requirementNature: row.requirement_nature,
    actionRequired: row.action_required,
  };
}

function mapQualification(row, evidenceMatches = []) {
  if (!row) return null;
  return {
    id: row.id,
    tenderId: row.tender_id,
    decision: row.decision,
    score: Number(row.score),
    readinessScore: Number(row.readiness_score),
    summary: row.summary,
    blockerRequirementIds: row.blocker_requirement_ids ?? [],
    warnings: row.warnings ?? [],
    assumptions: row.assumptions ?? [],
    actionItems: row.action_items ?? [],
    evidenceMatches,
    createdAt: row.created_at?.toISOString(),
  };
}

function mapRun(row) {
  if (!row) return null;
  return {
    id: row.id,
    tenderId: row.tender_id,
    qualificationId: row.qualification_id ?? undefined,
    status: row.status,
    model: row.model,
    promptVersion: row.prompt_version,
    requirementsTotal: row.requirements_total,
    deterministicMatches: row.deterministic_matches,
    semanticMatches: row.semantic_matches,
    errorMessage: row.error_message ?? undefined,
    startedAt: row.started_at?.toISOString(),
    completedAt: row.completed_at?.toISOString(),
    createdAt: row.created_at?.toISOString(),
  };
}

export async function createQualificationRun(input, pool = getPool()) {
  const result = await pool.query(
    `INSERT INTO qualification_runs (
      id, tender_id, status, model, prompt_version, requirements_total, started_at
    ) VALUES ($1, $2, 'running', $3, $4, $5, NOW()) RETURNING *`,
    [input.id, input.tenderId, input.model, input.promptVersion, input.requirementsTotal],
  );
  return mapRun(result.rows[0]);
}

export async function completeQualificationRun(id, values, pool = getPool()) {
  const result = await pool.query(
    `UPDATE qualification_runs SET
      qualification_id = $2, status = $3, deterministic_matches = $4,
      semantic_matches = $5, error_message = $6, completed_at = NOW()
     WHERE id = $1 RETURNING *`,
    [
      id,
      values.qualificationId ?? null,
      values.status,
      values.deterministicMatches ?? 0,
      values.semanticMatches ?? 0,
      values.errorMessage ?? null,
    ],
  );
  return mapRun(result.rows[0]);
}

export async function saveQualification(qualification, pool = getPool()) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(
      `INSERT INTO qualifications (
        id, tender_id, decision, score, readiness_score, summary,
        blocker_requirement_ids, warnings, assumptions, action_items
      ) VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb, $9::jsonb, $10::jsonb)`,
      [
        qualification.id,
        qualification.tenderId,
        qualification.decision,
        qualification.score,
        qualification.readinessScore,
        qualification.summary,
        JSON.stringify(qualification.blockerRequirementIds),
        JSON.stringify(qualification.warnings),
        JSON.stringify(qualification.assumptions),
        JSON.stringify(qualification.actionItems),
      ],
    );
    for (const match of qualification.evidenceMatches) {
      await client.query(
        `INSERT INTO evidence_matches (
          id, qualification_id, requirement_id, status, sources, reason, confidence,
          matched_value, requirement_nature, action_required
        ) VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7, $8::jsonb, $9, $10)`,
        [
          match.id,
          qualification.id,
          match.requirementId,
          match.status,
          JSON.stringify(match.sources),
          match.reason,
          match.confidence,
          match.matchedValue === undefined ? null : JSON.stringify(match.matchedValue),
          match.requirementNature,
          match.actionRequired,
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
  return qualification;
}

export async function findLatestQualification(tenderId, pool = getPool()) {
  const result = await pool.query(
    `SELECT * FROM qualifications WHERE tender_id = $1 ORDER BY created_at DESC LIMIT 1`,
    [tenderId],
  );
  if (!result.rowCount) return null;
  const matches = await pool.query(
    `SELECT * FROM evidence_matches WHERE qualification_id = $1 ORDER BY created_at`,
    [result.rows[0].id],
  );
  return mapQualification(result.rows[0], matches.rows.map(mapEvidenceMatch));
}

export async function findLatestQualificationRun(tenderId, pool = getPool()) {
  const result = await pool.query(
    `SELECT * FROM qualification_runs WHERE tender_id = $1 ORDER BY created_at DESC LIMIT 1`,
    [tenderId],
  );
  return mapRun(result.rows[0]);
}
