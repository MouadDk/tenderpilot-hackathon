const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function validId(id) {
  return typeof id === "string" && uuidPattern.test(id);
}

export default async function complianceRoutes(fastify, options) {
  const { service } = options;

  fastify.post("/tenders/:id/compliance", async (request, reply) => {
    if (!validId(request.params.id)) return reply.code(400).send({ error: "Invalid tender ID" });
    const result = await service.run(request.params.id);
    return reply.code(result.alreadyQueued ? 200 : 202).send(result);
  });

  fastify.get("/tenders/:id/compliance", async (request, reply) => {
    if (!validId(request.params.id)) return reply.code(400).send({ error: "Invalid tender ID" });
    return service.result(request.params.id);
  });

  fastify.patch("/compliance-findings/:id", async (request, reply) => {
    if (!validId(request.params.id)) return reply.code(400).send({ error: "Invalid finding ID" });
    const note = typeof request.body?.note === "string" ? request.body.note.slice(0, 1000) : undefined;
    return service.updateFinding(request.params.id, { status: request.body?.status, note });
  });

  fastify.post("/tenders/:id/proposal/approve", async (request, reply) => {
    if (!validId(request.params.id)) return reply.code(400).send({ error: "Invalid tender ID" });
    try {
      return await service.approveProposal(request.params.id);
    } catch (error) {
      if (error.statusCode === 409) return reply.code(409).send({ error: error.message, reasons: error.reasons ?? [] });
      throw error;
    }
  });
}
