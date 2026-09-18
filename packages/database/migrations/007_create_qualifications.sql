CREATE TABLE IF NOT EXISTS qualifications (
  id UUID PRIMARY KEY,
  tender_id UUID NOT NULL REFERENCES tenders(id) ON DELETE CASCADE,
  decision TEXT NOT NULL CHECK (decision IN ('go', 'no_go', 'needs_review')),
  score NUMERIC(5, 2) NOT NULL CHECK (score >= 0 AND score <= 100),
  summary TEXT NOT NULL,
  blocker_requirement_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  warnings JSONB NOT NULL DEFAULT '[]'::jsonb,
  assumptions JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS evidence_matches (
  id UUID PRIMARY KEY,
  qualification_id UUID NOT NULL REFERENCES qualifications(id) ON DELETE CASCADE,
  requirement_id UUID NOT NULL REFERENCES requirements(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK (status IN ('satisfied', 'not_satisfied', 'unknown', 'needs_review')),
  sources JSONB NOT NULL DEFAULT '[]'::jsonb,
  reason TEXT NOT NULL,
  confidence NUMERIC(4, 3) NOT NULL CHECK (confidence >= 0 AND confidence <= 1),
  matched_value JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (qualification_id, requirement_id)
);

CREATE TABLE IF NOT EXISTS qualification_runs (
  id UUID PRIMARY KEY,
  tender_id UUID NOT NULL REFERENCES tenders(id) ON DELETE CASCADE,
  qualification_id UUID REFERENCES qualifications(id) ON DELETE SET NULL,
  status TEXT NOT NULL CHECK (status IN ('queued', 'running', 'completed', 'failed', 'needs_review')),
  model TEXT NOT NULL,
  prompt_version TEXT NOT NULL,
  requirements_total INTEGER NOT NULL DEFAULT 0,
  deterministic_matches INTEGER NOT NULL DEFAULT 0,
  semantic_matches INTEGER NOT NULL DEFAULT 0,
  error_message TEXT,
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS qualifications_tender_idx
  ON qualifications(tender_id, created_at DESC);
CREATE INDEX IF NOT EXISTS evidence_matches_requirement_idx
  ON evidence_matches(requirement_id);
CREATE INDEX IF NOT EXISTS qualification_runs_tender_idx
  ON qualification_runs(tender_id, created_at DESC);
