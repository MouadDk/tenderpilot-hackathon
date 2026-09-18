ALTER TABLE qualifications
  ADD COLUMN IF NOT EXISTS readiness_score NUMERIC(5, 2) NOT NULL DEFAULT 0
    CHECK (readiness_score >= 0 AND readiness_score <= 100),
  ADD COLUMN IF NOT EXISTS action_items JSONB NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE evidence_matches
  ADD COLUMN IF NOT EXISTS requirement_nature TEXT NOT NULL DEFAULT 'eligibility'
    CHECK (requirement_nature IN (
      'eligibility', 'submission_document', 'contract_commitment',
      'scored_technical', 'informational'
    )),
  ADD COLUMN IF NOT EXISTS action_required BOOLEAN NOT NULL DEFAULT false;
