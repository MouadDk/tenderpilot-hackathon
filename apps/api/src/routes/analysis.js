const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function validId(id) {
  return typeof id === "string" && uuidPattern.test(id);
}

export default async function analysisRoutes(fastify, options) {
  const { service } = options;

  fastify.post("/tenders/:id/analyze", async (request, reply) => {
    if (!validId(request.params.id)) return reply.code(400).send({ error: "Invalid tender ID" });
    const result = await service.analyze(request.params.id);
    return reply.code(result.alreadyQueued ? 200 : 202).send(result);
  });

  fastify.get("/tenders/:id/analysis", async (request, reply) => {
    if (!validId(request.params.id)) return reply.code(400).send({ error: "Invalid tender ID" });
    return service.result(request.params.id);
  });

  fastify.patch("/tenders/:id/pages/:pageNumber/text", async (request, reply) => {
    if (!validId(request.params.id)) return reply.code(400).send({ error: "Invalid tender ID" });
    const pageNumber = Number.parseInt(request.params.pageNumber, 10);
    if (!Number.isInteger(pageNumber) || pageNumber < 1) {
      return reply.code(400).send({ error: "Invalid page number" });
    }
    const text = request.body?.text?.trim();
    const reason = request.body?.reason?.trim() || "Manual OCR correction";
    if (!text) return reply.code(400).send({ error: "Corrected page text is required" });
    if (text.length > 250_000) return reply.code(413).send({ error: "Corrected page text is too large" });
    const result = await service.correctPage({
      tenderId: request.params.id,
      pageNumber,
      text,
      reason,
    });
    return reply.code(202).send(result);
  });
}
