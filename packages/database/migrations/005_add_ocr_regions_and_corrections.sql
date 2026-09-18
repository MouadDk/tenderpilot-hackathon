ALTER TABLE tender_pages
  ADD COLUMN IF NOT EXISTS text_regions JSONB NOT NULL DEFAULT '[]'::jsonb;

CREATE TABLE IF NOT EXISTS tender_page_revisions (
  id UUID PRIMARY KEY,
  tender_page_id UUID NOT NULL REFERENCES tender_pages(id) ON DELETE CASCADE,
  tender_id UUID NOT NULL REFERENCES tenders(id) ON DELETE CASCADE,
  page_number INTEGER NOT NULL CHECK (page_number > 0),
  previous_text TEXT NOT NULL,
  corrected_text TEXT NOT NULL,
  reason TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS tender_page_revisions_page_idx
  ON tender_page_revisions(tender_page_id, created_at DESC);
