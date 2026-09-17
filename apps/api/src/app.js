import Fastify from "fastify";
import cors from "@fastify/cors";
import multipart from "@fastify/multipart";
import healthRoutes from "./routes/health.js";

/**
 * Builds and configures the Fastify application instance.
 * @param {import("fastify").FastifyServerOptions} [options]
 * @returns {import("fastify").FastifyInstance}
 */
export function buildApp(options = {}) {
  const app = Fastify({
    logger: options.logger ?? true,
    ...options,
  });

  app.register(cors, {
    origin: true,
  });

  app.register(multipart, {
    limits: {
      fileSize: 50 * 1024 * 1024, // 50MB
    },
  });

  app.register(healthRoutes);

  return app;
}
