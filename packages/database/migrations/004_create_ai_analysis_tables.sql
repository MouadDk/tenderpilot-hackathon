CREATE TABLE IF NOT EXISTS requirements (
  id UUID PRIMARY KEY,
  tender_id UUID NOT NULL REFERENCES tenders(id) ON DELETE CASCADE,
  statement TEXT NOT NULL CHECK (length(trim(statement)) > 0),
  category TEXT NOT NULL CHECK (category IN (
    'administrative', 'financial', 'technical', 'reference',
    'team', 'schedule', 'contractual', 'other'
  )),
  severity TEXT NOT NULL CHECK (severity IN ('mandatory', 'optional', 'eliminatory')),
  source_page INTEGER NOT NULL CHECK (source_page > 0),
  source_excerpt TEXT NOT NULL CHECK (length(trim(source_excerpt)) > 0),
  confidence NUMERIC(4, 3) NOT NULL CHECK (confidence >= 0 AND confidence <= 1),
  review_note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS llm_runs (
  id UUID PRIMARY KEY,
  tender_id UUID NOT NULL REFERENCES tenders(id) ON DELETE CASCADE,
  agent TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('queued', 'running', 'completed', 'failed', 'needs_review')),
  model TEXT NOT NULL,
  prompt_version TEXT NOT NULL,
  input_pages JSONB NOT NULL DEFAULT '[]'::jsonb,
  raw_response JSONB NOT NULL DEFAULT '[]'::jsonb,
  requirements_total INTEGER NOT NULL DEFAULT 0 CHECK (requirements_total >= 0),
  requirements_accepted INTEGER NOT NULL DEFAULT 0 CHECK (requirements_accepted >= 0),
  warnings JSONB NOT NULL DEFAULT '[]'::jsonb,
  error_message TEXT,
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS requirements_tender_id_idx
  ON requirements(tender_id, source_page, severity);
CREATE INDEX IF NOT EXISTS llm_runs_tender_id_idx
  ON llm_runs(tender_id, created_at DESC);
CREATE INDEX IF NOT EXISTS llm_runs_status_idx
  ON llm_runs(status);
