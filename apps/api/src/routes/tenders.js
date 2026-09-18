const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function validId(id) {
  return typeof id === "string" && uuidPattern.test(id);
}

export default async function tenderRoutes(fastify, options) {
  const { service } = options;

  fastify.post("/tenders", async (request, reply) => {
    const part = await request.file();
    const result = await service.upload(part);
    return reply.code(result.duplicate ? 200 : 201).send(result);
  });

  fastify.get("/tenders", async () => ({ tenders: await service.list() }));

  fastify.get("/tenders/:id", async (request, reply) => {
    if (!validId(request.params.id)) return reply.code(400).send({ error: "Invalid tender ID" });
    const tender = await service.find(request.params.id);
    return tender ?? reply.code(404).send({ error: "Tender not found" });
  });

  fastify.get("/tenders/:id/pages", async (request, reply) => {
    if (!validId(request.params.id)) return reply.code(400).send({ error: "Invalid tender ID" });
    const tender = await service.find(request.params.id);
    if (!tender) return reply.code(404).send({ error: "Tender not found" });
    return { pages: await service.pages(request.params.id) };
  });

  fastify.get("/tenders/:id/file", async (request, reply) => {
    if (!validId(request.params.id)) return reply.code(400).send({ error: "Invalid tender ID" });
    const result = await service.openFile(request.params.id);
    if (!result) return reply.code(404).send({ error: "Tender not found" });
    reply.header("Content-Type", "application/pdf");
    reply.header("Content-Disposition", `inline; filename="${result.tender.sourceFileName.replaceAll('"', "")}"`);
    return reply.send(result.stream);
  });

  fastify.get("/tenders/:id/pages/:pageNumber/image", async (request, reply) => {
    if (!validId(request.params.id)) return reply.code(400).send({ error: "Invalid tender ID" });
    const pageNum = Number.parseInt(request.params.pageNumber, 10);
    if (Number.isNaN(pageNum) || pageNum < 1) {
      return reply.code(400).send({ error: "Invalid page number" });
    }
    const result = await service.openPageImage(request.params.id, pageNum);
    if (!result) return reply.code(404).send({ error: "Page image not found" });
    reply.header("Content-Type", result.contentType);
    reply.header("Cache-Control", "public, max-age=86400");
    return reply.send(result.stream);
  });
}
