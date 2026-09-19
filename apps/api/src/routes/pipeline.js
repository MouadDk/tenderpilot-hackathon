const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function validId(id) {
  return typeof id === "string" && uuidPattern.test(id);
}

export default async function pipelineRoutes(fastify, options) {
  const { service } = options;

  fastify.post("/tenders/:id/pipeline", async (request, reply) => {
    if (!validId(request.params.id)) return reply.code(400).send({ error: "Invalid tender ID" });
    const result = await service.start(request.params.id, { fresh: request.body?.fresh === true });
    return reply.code(result.alreadyActive ? 200 : 202).send(result);
  });

  fastify.get("/tenders/:id/pipeline", async (request, reply) => {
    if (!validId(request.params.id)) return reply.code(400).send({ error: "Invalid tender ID" });
    return service.result(request.params.id);
  });

  fastify.post("/pipeline-runs/:id/answer", async (request, reply) => {
    if (!validId(request.params.id)) return reply.code(400).send({ error: "Invalid run ID" });
    return reply.code(202).send(await service.answer(request.params.id, { action: request.body?.action }));
  });

  fastify.post("/pipeline-runs/:id/retry", async (request, reply) => {
    if (!validId(request.params.id)) return reply.code(400).send({ error: "Invalid run ID" });
    return reply.code(202).send(await service.retry(request.params.id));
  });
}
