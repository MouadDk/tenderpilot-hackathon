import { missingAiConfiguration } from "@tenderpilot/agents";

/**
 * Registers health check routes.
 * @param {import("fastify").FastifyInstance} fastify
 */
export default async function healthRoutes(fastify, options) {
  const { checks, aiConfiguration = () => missingAiConfiguration(process.env) } = options;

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

    // Reported apart from `status`: the app runs without keys, the interface warns instead.
    const missing = aiConfiguration();
    return reply.code(status === "ok" ? 200 : 503).send({
      status,
      timestamp: new Date().toISOString(),
      service: "tenderpilot-api",
      services,
      ai: { status: missing.length ? "missing" : "ok", missing },
    });
  });
}
