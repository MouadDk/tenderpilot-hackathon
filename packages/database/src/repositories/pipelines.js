import { getPool } from "../client.js";

const ACTIVE = ["queued", "running", "waiting_human"];

function mapRun(row) {
  if (!row) return null;
  return {
    id: row.id,
    tenderId: row.tender_id,
    status: row.status,
    currentStep: row.current_step ?? undefined,
    steps: row.steps ?? [],
    pendingQuestion: row.pending_question ?? undefined,
    options: row.options ?? {},
    errorMessage: row.error_message ?? undefined,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
    completedAt: row.completed_at?.toISOString(),
  };
}

export async function createPipelineRun({ id, tenderId, steps, options = {} }, pool = getPool()) {
  const result = await pool.query(
    `INSERT INTO pipeline_runs (id, tender_id, status, steps, options)
     VALUES ($1, $2, 'queued', $3::jsonb, $4::jsonb) RETURNING *`,
    [id, tenderId, JSON.stringify(steps), JSON.stringify(options)],
  );
  return mapRun(result.rows[0]);
}

export async function findPipelineRun(id, pool = getPool()) {
  const result = await pool.query("SELECT * FROM pipeline_runs WHERE id = $1", [id]);
  return mapRun(result.rows[0]);
}

export async function findLatestPipelineRun(tenderId, pool = getPool()) {
  const result = await pool.query(
    "SELECT * FROM pipeline_runs WHERE tender_id = $1 ORDER BY created_at DESC LIMIT 1",
    [tenderId],
  );
  return mapRun(result.rows[0]);
}

export async function findActivePipelineRun(tenderId, pool = getPool()) {
  const result = await pool.query(
    "SELECT * FROM pipeline_runs WHERE tender_id = $1 AND status = ANY($2::text[]) ORDER BY created_at DESC LIMIT 1",
    [tenderId, ACTIVE],
  );
  return mapRun(result.rows[0]);
}

export async function updatePipelineRun(id, values, pool = getPool()) {
  const finished = ["completed", "stopped", "failed"].includes(values.status);
  const result = await pool.query(
    `UPDATE pipeline_runs SET
       status = COALESCE($2, status),
       current_step = CASE WHEN $3::boolean THEN $4 ELSE current_step END,
       pending_question = CASE WHEN $5::boolean THEN $6::jsonb ELSE pending_question END,
       error_message = CASE WHEN $7::boolean THEN $8 ELSE error_message END,
       completed_at = CASE WHEN $9::boolean THEN NOW() ELSE completed_at END,
       updated_at = NOW()
     WHERE id = $1 RETURNING *`,
    [
      id,
      values.status ?? null,
      "currentStep" in values, values.currentStep ?? null,
      "pendingQuestion" in values, values.pendingQuestion === undefined ? null : JSON.stringify(values.pendingQuestion),
      "errorMessage" in values, values.errorMessage ?? null,
      finished,
    ],
  );
  return mapRun(result.rows[0]);
}

/** Merges progress into one step of the run (read-modify-write under a row lock). */
export async function updatePipelineStep(id, stepKey, patch, pool = getPool()) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const current = await client.query("SELECT steps FROM pipeline_runs WHERE id = $1 FOR UPDATE", [id]);
    if (!current.rowCount) {
      await client.query("ROLLBACK");
      return null;
    }
    const steps = (current.rows[0].steps ?? []).map((step) => (step.key === stepKey ? { ...step, ...patch } : step));
    const result = await client.query(
      "UPDATE pipeline_runs SET steps = $2::jsonb, current_step = $3, updated_at = NOW() WHERE id = $1 RETURNING *",
      [id, JSON.stringify(steps), stepKey],
    );
    await client.query("COMMIT");
    return mapRun(result.rows[0]);
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}
