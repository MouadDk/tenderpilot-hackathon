import { getPool } from "../client.js";

function mapFinding(row) {
  return {
    id: row.id,
    proposalId: row.proposal_id,
    proposalSectionId: row.proposal_section_id ?? undefined,
    requirementId: row.requirement_id ?? undefined,
    severity: row.severity,
    code: row.code,
    message: row.message,
    status: row.status,
    origin: row.origin,
    repairable: row.repairable,
    fingerprint: row.fingerprint,
    quote: row.quote ?? undefined,
    resolutionNote: row.resolution_note ?? undefined,
    createdAt: row.created_at.toISOString(),
  };
}

function mapRun(row) {
  if (!row) return null;
  return {
    id: row.id,
    tenderId: row.tender_id,
    proposalId: row.proposal_id ?? undefined,
    status: row.status,
    model: row.model,
    promptVersion: row.prompt_version,
    rounds: row.rounds,
    sectionsRepaired: row.sections_repaired,
    openBlocking: row.open_blocking,
    warnings: row.warnings ?? [],
    errorMessage: row.error_message ?? undefined,
    startedAt: row.started_at?.toISOString(),
    completedAt: row.completed_at?.toISOString(),
    createdAt: row.created_at.toISOString(),
  };
}

/** Replaces the findings of a proposal with a new review, statuses included. */
export async function replaceComplianceFindings(proposalId, findings, pool = getPool()) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("DELETE FROM compliance_findings WHERE proposal_id = $1", [proposalId]);
    for (const finding of findings) {
      await client.query(
        `INSERT INTO compliance_findings (
           id, proposal_id, proposal_section_id, requirement_id, severity, code, message,
           status, origin, repairable, fingerprint, quote, resolution_note
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
        [
          finding.id,
          proposalId,
          finding.proposalSectionId ?? null,
          finding.requirementId ?? null,
          finding.severity,
          finding.code,
          finding.message,
          finding.status ?? "open",
          finding.origin,
          finding.repairable,
          finding.fingerprint,
          finding.quote ?? null,
          finding.resolutionNote ?? null,
        ],
      );
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
  return listComplianceFindings(proposalId, pool);
}

export async function listComplianceFindings(proposalId, pool = getPool()) {
  const result = await pool.query(
    `SELECT * FROM compliance_findings WHERE proposal_id = $1
     ORDER BY CASE severity WHEN 'blocker' THEN 0 WHEN 'error' THEN 1 WHEN 'warning' THEN 2 ELSE 3 END, created_at`,
    [proposalId],
  );
  return result.rows.map(mapFinding);
}

export async function findComplianceFinding(id, pool = getPool()) {
  const result = await pool.query("SELECT * FROM compliance_findings WHERE id = $1", [id]);
  return result.rows[0] ? mapFinding(result.rows[0]) : null;
}

export async function setComplianceFindingStatus(id, status, note, pool = getPool()) {
  const result = await pool.query(
    `UPDATE compliance_findings SET status = $2, resolution_note = $3, updated_at = NOW()
     WHERE id = $1 RETURNING *`,
    [id, status, note ?? null],
  );
  return result.rows[0] ? mapFinding(result.rows[0]) : null;
}

export async function setProposalStatus(proposalId, status, pool = getPool()) {
  const result = await pool.query(
    "UPDATE proposals SET status = $2, updated_at = NOW() WHERE id = $1 RETURNING id, status",
    [proposalId, status],
  );
  return result.rows[0] ?? null;
}

export async function createComplianceRun(input, pool = getPool()) {
  const result = await pool.query(
    `INSERT INTO compliance_runs (id, tender_id, proposal_id, status, model, prompt_version, started_at)
     VALUES ($1, $2, $3, 'running', $4, $5, NOW()) RETURNING *`,
    [input.id, input.tenderId, input.proposalId ?? null, input.model, input.promptVersion],
  );
  return mapRun(result.rows[0]);
}

export async function completeComplianceRun(id, values, pool = getPool()) {
  const result = await pool.query(
    `UPDATE compliance_runs SET
       status = $2, rounds = $3, sections_repaired = $4, open_blocking = $5,
       warnings = $6::jsonb, error_message = $7, completed_at = NOW()
     WHERE id = $1 RETURNING *`,
    [
      id,
      values.status,
      values.rounds ?? 0,
      values.sectionsRepaired ?? 0,
      values.openBlocking ?? 0,
      JSON.stringify(values.warnings ?? []),
      values.errorMessage ?? null,
    ],
  );
  return mapRun(result.rows[0]);
}

export async function findLatestComplianceRun(tenderId, pool = getPool()) {
  const result = await pool.query(
    "SELECT * FROM compliance_runs WHERE tender_id = $1 ORDER BY created_at DESC LIMIT 1",
    [tenderId],
  );
  return mapRun(result.rows[0]);
}
