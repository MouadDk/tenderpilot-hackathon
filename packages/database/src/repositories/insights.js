import { getPool } from "../client.js";

function mapInsights(row) {
  if (!row) return { contradictions: null, contradictionsMeta: null, marketComparison: null };
  return {
    contradictions: row.contradictions ?? null,
    contradictionsMeta: row.contradictions_meta ?? null,
    marketComparison: row.market_comparison ?? null,
    contradictionsAt: row.contradictions_at?.toISOString(),
    marketComparisonAt: row.market_comparison_at?.toISOString(),
  };
}

export async function findTenderInsights(tenderId, pool = getPool()) {
  const result = await pool.query("SELECT * FROM tender_insights WHERE tender_id = $1", [tenderId]);
  return mapInsights(result.rows[0]);
}

export async function saveTenderContradictions(tenderId, { contradictions, meta }, pool = getPool()) {
  await pool.query(
    `INSERT INTO tender_insights (tender_id, contradictions, contradictions_meta, contradictions_at)
     VALUES ($1, $2::jsonb, $3::jsonb, NOW())
     ON CONFLICT (tender_id) DO UPDATE SET
       contradictions = EXCLUDED.contradictions,
       contradictions_meta = EXCLUDED.contradictions_meta,
       contradictions_at = EXCLUDED.contradictions_at`,
    [tenderId, JSON.stringify(contradictions), JSON.stringify(meta ?? {})],
  );
}

export async function saveMarketComparison(tenderId, comparison, pool = getPool()) {
  await pool.query(
    `INSERT INTO tender_insights (tender_id, market_comparison, market_comparison_at)
     VALUES ($1, $2::jsonb, NOW())
     ON CONFLICT (tender_id) DO UPDATE SET
       market_comparison = EXCLUDED.market_comparison,
       market_comparison_at = EXCLUDED.market_comparison_at`,
    [tenderId, JSON.stringify(comparison)],
  );
}
