-- One orchestrated analysis of a tender. The LangGraph checkpointer stores the graph
-- state in its own tables; this table holds what the interface shows: step progress,
-- the question waiting for a human, and the final outcome.
CREATE TABLE IF NOT EXISTS pipeline_runs (
  id UUID PRIMARY KEY,
  tender_id UUID NOT NULL REFERENCES tenders(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK (status IN ('queued', 'running', 'waiting_human', 'completed', 'stopped', 'failed')),
  current_step TEXT,
  steps JSONB NOT NULL DEFAULT '[]'::jsonb,
  pending_question JSONB,
  options JSONB NOT NULL DEFAULT '{}'::jsonb,
  error_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS pipeline_runs_tender_idx
  ON pipeline_runs(tender_id, created_at DESC);
