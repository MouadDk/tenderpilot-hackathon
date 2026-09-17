CREATE TABLE IF NOT EXISTS tenders (
  id UUID PRIMARY KEY,
  reference TEXT,
  title TEXT,
  contracting_authority TEXT,
  execution_location TEXT,
  submission_deadline TIMESTAMPTZ,
  estimated_amount_mad NUMERIC(16, 2),
  source_file_name TEXT NOT NULL,
  stored_file_name TEXT NOT NULL,
  file_path TEXT NOT NULL,
  file_hash CHAR(64) NOT NULL UNIQUE,
  mime_type TEXT NOT NULL CHECK (mime_type = 'application/pdf'),
  file_size BIGINT NOT NULL CHECK (file_size > 0),
  page_count INTEGER NOT NULL DEFAULT 0 CHECK (page_count >= 0),
  status TEXT NOT NULL CHECK (status IN ('uploaded', 'queued', 'processing', 'ready', 'failed', 'needs_review')),
  error_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS tender_pages (
  id UUID PRIMARY KEY,
  tender_id UUID NOT NULL REFERENCES tenders(id) ON DELETE CASCADE,
  page_number INTEGER NOT NULL CHECK (page_number > 0),
  extraction_method TEXT NOT NULL CHECK (extraction_method IN ('text', 'ocr', 'unreadable')),
  status TEXT NOT NULL CHECK (status IN ('pending', 'processed', 'failed')),
  text TEXT NOT NULL DEFAULT '',
  confidence NUMERIC(4, 3) CHECK (confidence IS NULL OR (confidence >= 0 AND confidence <= 1)),
  warnings JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tender_id, page_number)
);

CREATE TABLE IF NOT EXISTS extraction_runs (
  id UUID PRIMARY KEY,
  tender_id UUID NOT NULL REFERENCES tenders(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK (status IN ('queued', 'running', 'completed', 'failed', 'needs_review')),
  pages_total INTEGER NOT NULL DEFAULT 0 CHECK (pages_total >= 0),
  pages_processed INTEGER NOT NULL DEFAULT 0 CHECK (pages_processed >= 0),
  processor_version TEXT NOT NULL,
  errors JSONB NOT NULL DEFAULT '[]'::jsonb,
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS tender_pages_tender_id_idx ON tender_pages(tender_id);
CREATE INDEX IF NOT EXISTS extraction_runs_tender_id_idx ON extraction_runs(tender_id);
CREATE INDEX IF NOT EXISTS tenders_status_idx ON tenders(status);
