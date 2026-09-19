CREATE TABLE IF NOT EXISTS compliance_findings (
  id UUID PRIMARY KEY,
  proposal_id UUID NOT NULL REFERENCES proposals(id) ON DELETE CASCADE,
  proposal_section_id UUID REFERENCES proposal_sections(id) ON DELETE SET NULL,
  requirement_id UUID,
  severity TEXT NOT NULL CHECK (severity IN ('info', 'warning', 'error', 'blocker')),
  code TEXT NOT NULL CHECK (code ~ '^[A-Z0-9_]+$'),
  message TEXT NOT NULL CHECK (length(trim(message)) > 0),
  status TEXT NOT NULL CHECK (status IN ('open', 'resolved', 'accepted_risk')),
  origin TEXT NOT NULL CHECK (origin IN ('rule', 'model')),
  repairable BOOLEAN NOT NULL DEFAULT false,
  fingerprint TEXT NOT NULL,
  quote TEXT,
  resolution_note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS compliance_runs (
  id UUID PRIMARY KEY,
  tender_id UUID NOT NULL REFERENCES tenders(id) ON DELETE CASCADE,
  proposal_id UUID REFERENCES proposals(id) ON DELETE SET NULL,
  status TEXT NOT NULL CHECK (status IN ('running', 'completed', 'failed', 'needs_review')),
  model TEXT NOT NULL,
  prompt_version TEXT NOT NULL,
  rounds INTEGER NOT NULL DEFAULT 0,
  sections_repaired INTEGER NOT NULL DEFAULT 0,
  open_blocking INTEGER NOT NULL DEFAULT 0,
  warnings JSONB NOT NULL DEFAULT '[]'::jsonb,
  error_message TEXT,
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS compliance_findings_proposal_idx
  ON compliance_findings(proposal_id, severity, status);
CREATE INDEX IF NOT EXISTS compliance_runs_tender_idx
  ON compliance_runs(tender_id, created_at DESC);
