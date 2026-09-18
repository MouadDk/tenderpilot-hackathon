const allowedSourceTypes = new Set(["profile", "document", "reference", "team_member"]);

export default async function knowledgeRoutes(fastify, options) {
  const { service } = options;

  fastify.get("/company/knowledge/status", async () => service.status());

  fastify.post("/company/knowledge/index", async (_request, reply) => {
    const result = await service.index();
    return reply.code(200).send(result);
  });

  fastify.post("/company/knowledge/search", async (request, reply) => {
    const query = request.body?.query?.trim();
    if (!query) return reply.code(400).send({ error: "A search query is required" });
    if (query.length > 2_000) return reply.code(413).send({ error: "Search query is too large" });
    const limit = Number(request.body?.limit ?? 8);
    if (!Number.isInteger(limit) || limit < 1 || limit > 25) {
      return reply.code(400).send({ error: "Limit must be an integer between 1 and 25" });
    }
    const sourceTypes = request.body?.sourceTypes ?? [];
    if (!Array.isArray(sourceTypes) || sourceTypes.some((type) => !allowedSourceTypes.has(type))) {
      return reply.code(400).send({ error: "Invalid company source type" });
    }
    return service.search({ query, limit, sourceTypes });
  });
}
