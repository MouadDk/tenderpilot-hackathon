CREATE TABLE IF NOT EXISTS proposals (
  id UUID PRIMARY KEY,
  tender_id UUID NOT NULL UNIQUE REFERENCES tenders(id) ON DELETE CASCADE,
  qualification_id UUID REFERENCES qualifications(id) ON DELETE SET NULL,
  title TEXT NOT NULL CHECK (length(trim(title)) > 0),
  status TEXT NOT NULL CHECK (status IN ('draft', 'in_review', 'approved', 'exported')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS proposal_sections (
  id UUID PRIMARY KEY,
  proposal_id UUID NOT NULL REFERENCES proposals(id) ON DELETE CASCADE,
  section_key TEXT NOT NULL CHECK (section_key ~ '^[a-z_]+$'),
  title TEXT NOT NULL CHECK (length(trim(title)) > 0),
  position INTEGER NOT NULL CHECK (position >= 0),
  content TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL CHECK (status IN ('generated', 'needs_review', 'approved', 'rejected')),
  requirement_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  evidence_sources JSONB NOT NULL DEFAULT '[]'::jsonb,
  missing_items JSONB NOT NULL DEFAULT '[]'::jsonb,
  warnings JSONB NOT NULL DEFAULT '[]'::jsonb,
  last_edited_by TEXT NOT NULL CHECK (last_edited_by IN ('agent', 'human')),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (proposal_id, section_key)
);

CREATE TABLE IF NOT EXISTS human_revisions (
  id UUID PRIMARY KEY,
  proposal_section_id UUID NOT NULL REFERENCES proposal_sections(id) ON DELETE CASCADE,
  previous_content TEXT NOT NULL,
  revised_content TEXT NOT NULL,
  instruction TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS writer_runs (
  id UUID PRIMARY KEY,
  tender_id UUID NOT NULL REFERENCES tenders(id) ON DELETE CASCADE,
  proposal_id UUID REFERENCES proposals(id) ON DELETE SET NULL,
  status TEXT NOT NULL CHECK (status IN ('queued', 'running', 'completed', 'failed', 'needs_review')),
  model TEXT NOT NULL,
  prompt_version TEXT NOT NULL,
  sections_total INTEGER NOT NULL DEFAULT 0,
  sections_generated INTEGER NOT NULL DEFAULT 0,
  sections_protected INTEGER NOT NULL DEFAULT 0,
  warnings JSONB NOT NULL DEFAULT '[]'::jsonb,
  error_message TEXT,
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS proposal_sections_proposal_idx
  ON proposal_sections(proposal_id, position);
CREATE INDEX IF NOT EXISTS human_revisions_section_idx
  ON human_revisions(proposal_section_id, created_at DESC);
CREATE INDEX IF NOT EXISTS writer_runs_tender_idx
  ON writer_runs(tender_id, created_at DESC);
