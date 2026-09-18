CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE IF NOT EXISTS company_chunks (
  id UUID PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES company_profiles(id) ON DELETE CASCADE,
  source_type TEXT NOT NULL CHECK (source_type IN ('profile', 'document', 'reference', 'team_member')),
  source_id TEXT NOT NULL,
  source_title TEXT NOT NULL,
  chunk_index INTEGER NOT NULL CHECK (chunk_index >= 0),
  content TEXT NOT NULL CHECK (length(trim(content)) > 0),
  content_hash CHAR(64) NOT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  embedding vector(512) NOT NULL,
  embedding_model TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (source_type, source_id, chunk_index)
);

CREATE INDEX IF NOT EXISTS company_chunks_source_idx
  ON company_chunks(source_type, source_id);

CREATE INDEX IF NOT EXISTS company_chunks_embedding_hnsw_idx
  ON company_chunks USING hnsw (embedding vector_cosine_ops);
