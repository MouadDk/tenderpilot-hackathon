-- The Word file frozen at each "Valider le mémoire final". The draft export always shows
-- the current state; a final version never changes, even if a section is edited later.
CREATE TABLE IF NOT EXISTS proposal_final_versions (
  id UUID PRIMARY KEY,
  proposal_id UUID NOT NULL REFERENCES proposals(id) ON DELETE CASCADE,
  tender_id UUID NOT NULL REFERENCES tenders(id) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  file_name TEXT NOT NULL,
  docx BYTEA NOT NULL,
  approved_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (proposal_id, version)
);

CREATE INDEX IF NOT EXISTS proposal_final_versions_tender_idx
  ON proposal_final_versions(tender_id, version DESC);
