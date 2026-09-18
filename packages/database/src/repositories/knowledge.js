import { getPool } from "../client.js";

function vectorLiteral(values) {
  return `[${values.map((value) => Number(value)).join(",")}]`;
}

function mapChunk(row) {
  return {
    id: row.id,
    companyId: row.company_id,
    sourceType: row.source_type,
    sourceId: row.source_id,
    sourceTitle: row.source_title,
    chunkIndex: row.chunk_index,
    content: row.content,
    contentHash: row.content_hash,
    metadata: row.metadata ?? {},
    embeddingModel: row.embedding_model,
    similarity: row.similarity === undefined ? undefined : Number(row.similarity),
    semanticSimilarity: row.semantic_similarity === undefined ? undefined : Number(row.semantic_similarity),
    lexicalHits: row.lexical_hits === undefined ? undefined : Number(row.lexical_hits),
    createdAt: row.created_at?.toISOString(),
    updatedAt: row.updated_at?.toISOString(),
  };
}

export async function listCompanyChunkFingerprints(pool = getPool()) {
  const result = await pool.query(
    `SELECT id, source_type, source_id, chunk_index, content_hash, embedding_model
     FROM company_chunks`,
  );
  return result.rows.map((row) => ({
    id: row.id,
    sourceType: row.source_type,
    sourceId: row.source_id,
    chunkIndex: row.chunk_index,
    contentHash: row.content_hash,
    embeddingModel: row.embedding_model,
  }));
}

export async function upsertCompanyChunks(chunks, pool = getPool()) {
  if (!chunks.length) return;
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    for (const chunk of chunks) {
      await client.query(
        `INSERT INTO company_chunks (
          id, company_id, source_type, source_id, source_title, chunk_index,
          content, content_hash, metadata, embedding, embedding_model
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10::vector, $11)
        ON CONFLICT (source_type, source_id, chunk_index) DO UPDATE SET
          company_id = EXCLUDED.company_id,
          source_title = EXCLUDED.source_title,
          content = EXCLUDED.content,
          content_hash = EXCLUDED.content_hash,
          metadata = EXCLUDED.metadata,
          embedding = EXCLUDED.embedding,
          embedding_model = EXCLUDED.embedding_model,
          updated_at = NOW()`,
        [
          chunk.id,
          chunk.companyId,
          chunk.sourceType,
          chunk.sourceId,
          chunk.sourceTitle,
          chunk.chunkIndex,
          chunk.content,
          chunk.contentHash,
          JSON.stringify(chunk.metadata ?? {}),
          vectorLiteral(chunk.embedding),
          chunk.embeddingModel,
        ],
      );
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function deleteStaleCompanyChunks(keys, pool = getPool()) {
  const result = await pool.query(
    `DELETE FROM company_chunks AS chunk
     WHERE NOT EXISTS (
       SELECT 1
       FROM jsonb_to_recordset($1::jsonb)
         AS keep(source_type TEXT, source_id TEXT, chunk_index INTEGER)
       WHERE keep.source_type = chunk.source_type
         AND keep.source_id = chunk.source_id
         AND keep.chunk_index = chunk.chunk_index
     )`,
    [JSON.stringify(keys)],
  );
  return result.rowCount;
}

export async function searchCompanyChunks(
  embedding,
  { limit = 8, sourceTypes = [], queryTerms = [] } = {},
  pool = getPool(),
) {
  const result = await pool.query(
    `SELECT company_chunks.*,
            1 - (embedding <=> $1::vector) AS semantic_similarity,
            lexical.lexical_hits,
            LEAST(1, 1 - (embedding <=> $1::vector) + LEAST(lexical.lexical_hits, 4) * 0.06) AS similarity
     FROM company_chunks
     CROSS JOIN LATERAL (
       SELECT COUNT(*)::integer AS lexical_hits
       FROM unnest($4::text[]) AS term
       WHERE lower(company_chunks.content) LIKE '%' || term || '%'
     ) AS lexical
     WHERE (cardinality($3::text[]) = 0 OR source_type = ANY($3::text[]))
     ORDER BY similarity DESC, embedding <=> $1::vector
     LIMIT $2`,
    [vectorLiteral(embedding), limit, sourceTypes, queryTerms],
  );
  return result.rows.map(mapChunk);
}

export async function getCompanyKnowledgeStatus(pool = getPool()) {
  const result = await pool.query(
    `SELECT source_type, COUNT(*)::integer AS count, MAX(updated_at) AS updated_at
     FROM company_chunks
     GROUP BY source_type
     ORDER BY source_type`,
  );
  const sources = result.rows.map((row) => ({
    sourceType: row.source_type,
    count: row.count,
    updatedAt: row.updated_at?.toISOString(),
  }));
  return {
    totalChunks: sources.reduce((total, item) => total + item.count, 0),
    sources,
  };
}
