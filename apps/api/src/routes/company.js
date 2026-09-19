export default async function companyRoutes(fastify, options) {
  const { service } = options;

  fastify.get("/company", async () => {
    return service.getCompleteData();
  });

  fastify.get("/company/profile", async () => {
    const profile = await service.getProfile();
    return { profile };
  });

  fastify.get("/company/references", async () => {
    const references = await service.getReferences();
    return { references };
  });

  fastify.get("/company/team", async () => {
    const team = await service.getTeam();
    return { team };
  });

  fastify.get("/company/documents", async () => {
    const documents = await service.getDocuments();
    return { documents };
  });

  // Editing the profile: entered once, reused for every tender.
  const validId = (id) => typeof id === "string" && /^[A-Za-z0-9_-]{1,80}$/.test(id);
  const requireId = (request, reply) => {
    if (validId(request.params.id)) return true;
    reply.code(400).send({ error: "Identifiant invalide" });
    return false;
  };

  fastify.put("/company/profile", async (request) => service.updateProfile(request.body));

  fastify.post("/company/references", async (request, reply) => reply.code(201).send(await service.saveReference(request.body)));
  fastify.put("/company/references/:id", async (request, reply) => (requireId(request, reply) ? service.saveReference(request.body, request.params.id) : reply));
  fastify.delete("/company/references/:id", async (request, reply) => (requireId(request, reply) ? service.deleteReference(request.params.id) : reply));

  fastify.post("/company/team", async (request, reply) => reply.code(201).send(await service.saveTeamMember(request.body)));
  fastify.put("/company/team/:id", async (request, reply) => (requireId(request, reply) ? service.saveTeamMember(request.body, request.params.id) : reply));
  fastify.delete("/company/team/:id", async (request, reply) => (requireId(request, reply) ? service.deleteTeamMember(request.params.id) : reply));

  fastify.put("/company/documents/:id/dates", async (request, reply) => (requireId(request, reply) ? service.updateDocumentDates(request.params.id, request.body ?? {}) : reply));

  fastify.post("/company/past-proposals", async (request, reply) => reply.code(201).send(await service.addPastProposal(await request.file())));
  fastify.delete("/company/past-proposals/:id", async (request, reply) => (requireId(request, reply) ? service.deletePastProposal(request.params.id) : reply));
}
