const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export default async function qualificationRoutes(fastify, options) {
  const { service } = options;
  fastify.post("/tenders/:id/qualify", async (request, reply) => {
    if (!uuidPattern.test(request.params.id)) return reply.code(400).send({ error: "Invalid tender ID" });
    const result = await service.qualify(request.params.id);
    return reply.code(result.alreadyQueued ? 200 : 202).send(result);
  });
  fastify.get("/tenders/:id/qualification", async (request, reply) => {
    if (!uuidPattern.test(request.params.id)) return reply.code(400).send({ error: "Invalid tender ID" });
    return service.result(request.params.id);
  });
}
