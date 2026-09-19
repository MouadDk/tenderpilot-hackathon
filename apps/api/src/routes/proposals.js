const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_SECTION_LENGTH = 60_000;
const MAX_INSTRUCTION_LENGTH = 2_000;

function validId(id) {
  return typeof id === "string" && uuidPattern.test(id);
}

function optionalInstruction(body) {
  const instruction = body?.instruction?.trim();
  return instruction ? instruction.slice(0, MAX_INSTRUCTION_LENGTH) : undefined;
}

export default async function proposalRoutes(fastify, options) {
  const { service } = options;

  fastify.post("/tenders/:id/proposal", async (request, reply) => {
    if (!validId(request.params.id)) return reply.code(400).send({ error: "Invalid tender ID" });
    const result = await service.generate(request.params.id, { force: request.body?.force === true });
    return reply.code(result.alreadyQueued ? 200 : 202).send(result);
  });

  fastify.get("/tenders/:id/proposal", async (request, reply) => {
    if (!validId(request.params.id)) return reply.code(400).send({ error: "Invalid tender ID" });
    return service.result(request.params.id);
  });

  fastify.get("/tenders/:id/proposal/export.docx", async (request, reply) => {
    if (!validId(request.params.id)) return reply.code(400).send({ error: "Invalid tender ID" });
    const { buffer, fileName } = await service.exportDocx(request.params.id);
    reply.header("Content-Type", "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
    reply.header("Content-Disposition", `attachment; filename="${fileName.replaceAll('"', "")}"`);
    return reply.send(buffer);
  });

  fastify.get("/tenders/:id/proposal/final.docx", async (request, reply) => {
    if (!validId(request.params.id)) return reply.code(400).send({ error: "Invalid tender ID" });
    const { buffer, fileName } = await service.finalDocx(request.params.id);
    reply.header("Content-Type", "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
    reply.header("Content-Disposition", `attachment; filename="${fileName.replaceAll('"', "")}"`);
    return reply.send(buffer);
  });

  fastify.patch("/proposal-sections/:id", async (request, reply) => {
    if (!validId(request.params.id)) return reply.code(400).send({ error: "Invalid section ID" });
    const content = request.body?.content?.trim();
    if (!content) return reply.code(400).send({ error: "Section content is required" });
    if (content.length > MAX_SECTION_LENGTH) return reply.code(413).send({ error: "Section content is too large" });
    return service.editSection(request.params.id, { content, instruction: optionalInstruction(request.body) });
  });

  fastify.post("/proposal-sections/:id/approve", async (request, reply) => {
    if (!validId(request.params.id)) return reply.code(400).send({ error: "Invalid section ID" });
    return service.approveSection(request.params.id);
  });

  fastify.post("/proposal-sections/:id/reopen", async (request, reply) => {
    if (!validId(request.params.id)) return reply.code(400).send({ error: "Invalid section ID" });
    return service.reopenSection(request.params.id);
  });

  fastify.post("/proposal-sections/:id/regenerate", async (request, reply) => {
    if (!validId(request.params.id)) return reply.code(400).send({ error: "Invalid section ID" });
    const result = await service.regenerateSection(request.params.id, { instruction: optionalInstruction(request.body) });
    return reply.code(result.alreadyQueued ? 200 : 202).send(result);
  });
}
