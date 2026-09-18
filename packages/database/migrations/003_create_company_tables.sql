CREATE TABLE IF NOT EXISTS company_profiles (
  id TEXT PRIMARY KEY,
  legal_name TEXT NOT NULL,
  legal_form TEXT NOT NULL,
  identifiers JSONB NOT NULL DEFAULT '{}'::jsonb,
  headquarters TEXT NOT NULL,
  established_year INTEGER NOT NULL,
  employee_count INTEGER NOT NULL DEFAULT 0,
  annual_revenue_ht_mad JSONB NOT NULL DEFAULT '{}'::jsonb,
  certifications JSONB NOT NULL DEFAULT '[]'::jsonb,
  sectors JSONB NOT NULL DEFAULT '[]'::jsonb,
  document_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  reference_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  team_member_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS company_documents (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  file_name TEXT NOT NULL,
  file_path TEXT,
  status TEXT NOT NULL DEFAULT 'available',
  issued_at DATE,
  expires_at DATE,
  extracted_text TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS reference_projects (
  id TEXT PRIMARY KEY,
  client TEXT NOT NULL,
  sector TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  amount_ht_mad NUMERIC(16, 2) NOT NULL,
  start_year INTEGER NOT NULL,
  duration_months INTEGER NOT NULL,
  has_completion_certificate BOOLEAN NOT NULL DEFAULT false,
  keywords JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS team_members (
  id TEXT PRIMARY KEY,
  initials TEXT NOT NULL,
  role TEXT NOT NULL,
  years_experience INTEGER NOT NULL DEFAULT 0,
  degree TEXT NOT NULL,
  certifications JSONB NOT NULL DEFAULT '[]'::jsonb,
  languages JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS reference_projects_sector_idx ON reference_projects(sector);
CREATE INDEX IF NOT EXISTS reference_projects_amount_idx ON reference_projects(amount_ht_mad);
CREATE INDEX IF NOT EXISTS team_members_role_idx ON team_members(role);
