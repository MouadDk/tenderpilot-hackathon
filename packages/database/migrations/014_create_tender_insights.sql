-- Bonus analyses of a tender: contradictions inside the CPS itself (computed after the
-- extraction) and the comparison with the company's similar past contracts (computed
-- with the qualification). One row per tender, each part replaced when recomputed.
CREATE TABLE IF NOT EXISTS tender_insights (
  tender_id UUID PRIMARY KEY REFERENCES tenders(id) ON DELETE CASCADE,
  contradictions JSONB,
  contradictions_meta JSONB,
  market_comparison JSONB,
  contradictions_at TIMESTAMPTZ,
  market_comparison_at TIMESTAMPTZ
);
