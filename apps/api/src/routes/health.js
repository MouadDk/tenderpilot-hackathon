/**
 * Registers health check routes.
 * @param {import("fastify").FastifyInstance} fastify
 */
export default async function healthRoutes(fastify, options) {
  const { checks } = options;

  fastify.get("/health", async (_request, reply) => {
    const [postgres, redis, ocr] = await Promise.allSettled([
      checks.postgres(),
      checks.redis(),
      checks.ocr(),
    ]);
    const services = {
      api: "ok",
      postgres: postgres.status === "fulfilled" ? "ok" : "error",
      redis: redis.status === "fulfilled" ? "ok" : "error",
      ocr: ocr.status === "fulfilled" ? "ok" : "error",
    };
    const status = Object.values(services).every((service) => service === "ok")
      ? "ok"
      : "degraded";

    return reply.code(status === "ok" ? 200 : 503).send({
      status,
      timestamp: new Date().toISOString(),
      service: "tenderpilot-api",
      services,
    });
  });
}
