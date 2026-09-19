-- The sources each paragraph was written from, in paragraph order, so every paragraph of
-- the mémoire can be traced to the reference, CV or past proposal it relies on.
ALTER TABLE proposal_sections
  ADD COLUMN IF NOT EXISTS paragraph_sources JSONB NOT NULL DEFAULT '[]'::jsonb;
