import { randomUUID } from "node:crypto";
import {
  deleteStaleCompanyChunks,
  getCompanyKnowledgeStatus,
  getCompanyProfile,
  listCompanyChunkFingerprints,
  listCompanyDocuments,
  listReferenceProjects,
  listTeamMembers,
  searchCompanyChunks,
  upsertCompanyChunks,
} from "@tenderpilot/database";
import { createEmbeddingClient } from "./model-clients.js";
import { buildCompanyChunks } from "./company-chunks.js";

function chunkKey(chunk) {
  return `${chunk.sourceType}:${chunk.sourceId}:${chunk.chunkIndex}`;
}

const SEARCH_STOP_WORDS = new Set([
  "avec", "dans", "elle", "entreprise", "est", "est-ce", "pour", "possede", "possède",
  "que", "quelle", "quelles", "sont", "une", "validite", "validité", "ayant", "moins",
]);

export function getSearchTerms(query) {
  return [...new Set(String(query || "")
    .toLocaleLowerCase("fr")
    .match(/[\p{L}\p{N}.-]+/gu)
    ?.filter((term) => term.length >= 3 && !SEARCH_STOP_WORDS.has(term)) ?? [])]
    .slice(0, 12);
}

export function validateEmbedding(embedding, expectedDimensions) {
  if (!Array.isArray(embedding) || embedding.length !== expectedDimensions) {
    throw new Error(`Embedding must contain exactly ${expectedDimensions} dimensions`);
  }
  if (embedding.some((value) => !Number.isFinite(value))) {
    throw new Error("Embedding contains a non-finite value");
  }
  return embedding;
}

export async function indexCompanyKnowledge({
  pool,
  embeddingClient = createEmbeddingClient(),
  batchSize = 32,
} = {}) {
  const [profile, documents, references, team, fingerprints] = await Promise.all([
    getCompanyProfile(pool),
    listCompanyDocuments(pool),
    listReferenceProjects(pool),
    listTeamMembers(pool),
    listCompanyChunkFingerprints(pool),
  ]);
  const chunks = buildCompanyChunks({ profile, documents, references, team });
  const existing = new Map(fingerprints.map((item) => [chunkKey(item), item]));
  const changed = chunks.filter((chunk) => {
    const previous = existing.get(chunkKey(chunk));
    return !previous || previous.contentHash !== chunk.contentHash || previous.embeddingModel !== embeddingClient.model;
  });

  for (let index = 0; index < changed.length; index += batchSize) {
    const batch = changed.slice(index, index + batchSize);
    const embeddings = await embeddingClient.embed(batch.map((chunk) => chunk.content));
    if (embeddings.length !== batch.length) {
      throw new Error("Embedding provider returned a different number of vectors than inputs");
    }
    const embedded = batch.map((chunk, position) => ({
      ...chunk,
      id: existing.get(chunkKey(chunk))?.id ?? randomUUID(),
      embedding: validateEmbedding(embeddings[position], embeddingClient.dimensions),
      embeddingModel: embeddingClient.model,
    }));
    await upsertCompanyChunks(embedded, pool);
  }

  const deleted = await deleteStaleCompanyChunks(
    chunks.map(({ sourceType, sourceId, chunkIndex }) => ({ source_type: sourceType, source_id: sourceId, chunk_index: chunkIndex })),
    pool,
  );
  const status = await getCompanyKnowledgeStatus(pool);
  return {
    ...status,
    embeddedChunks: changed.length,
    reusedChunks: chunks.length - changed.length,
    deletedChunks: deleted,
    embeddingModel: embeddingClient.model,
    dimensions: embeddingClient.dimensions,
  };
}

export async function searchCompanyKnowledge(
  query,
  {
    pool,
    embeddingClient = createEmbeddingClient(),
    limit = 8,
    sourceTypes = [],
    minimumSimilarity = 0.25,
  } = {},
) {
  const normalizedQuery = String(query || "").trim();
  if (!normalizedQuery) throw new Error("A knowledge search query is required");
  const [embedding] = await embeddingClient.embed([normalizedQuery]);
  validateEmbedding(embedding, embeddingClient.dimensions);
  const matches = await searchCompanyChunks(
    embedding,
    { limit, sourceTypes, queryTerms: getSearchTerms(normalizedQuery) },
    pool,
  );
  return matches.filter((match) => match.similarity >= minimumSimilarity);
}
