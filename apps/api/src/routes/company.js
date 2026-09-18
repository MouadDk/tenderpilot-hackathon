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
}
