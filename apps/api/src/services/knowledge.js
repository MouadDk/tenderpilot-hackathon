import { createEmbeddingClient, indexCompanyKnowledge, searchCompanyKnowledge } from "@tenderpilot/agents";
import { getCompanyKnowledgeStatus } from "@tenderpilot/database";

export function createKnowledgeService({ pool, embeddingClientFactory = createEmbeddingClient }) {
  return {
    status() {
      return getCompanyKnowledgeStatus(pool);
    },
    index() {
      return indexCompanyKnowledge({ pool, embeddingClient: embeddingClientFactory() });
    },
    async search({ query, limit = 8, sourceTypes = [] }) {
      const matches = await searchCompanyKnowledge(query, {
        pool,
        embeddingClient: embeddingClientFactory(),
        limit,
        sourceTypes,
      });
      return { query, matches };
    },
  };
}
