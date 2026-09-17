ALTER TABLE tender_pages
  ADD COLUMN IF NOT EXISTS page_image_path TEXT,
  ADD COLUMN IF NOT EXISTS image_checksum CHAR(64),
  ADD COLUMN IF NOT EXISTS processor_version TEXT NOT NULL DEFAULT 'pdfjs-1',
  ADD COLUMN IF NOT EXISTS ocr_attempts JSONB NOT NULL DEFAULT '[]'::jsonb;
