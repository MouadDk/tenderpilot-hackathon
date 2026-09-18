import Fastify from "fastify";
import cors from "@fastify/cors";
import multipart from "@fastify/multipart";
import healthRoutes from "./routes/health.js";
import tenderRoutes from "./routes/tenders.js";
import companyRoutes from "./routes/company.js";
import analysisRoutes from "./routes/analysis.js";

/**
 * Builds and configures the Fastify application instance.
 * @param {import("fastify").FastifyServerOptions} [options]
 * @returns {import("fastify").FastifyInstance}
 */
export function buildApp(options = {}) {
  const {
    healthChecks = { postgres: async () => {}, redis: async () => {}, ocr: async () => {} },
    tenderService = null,
    companyService = null,
    analysisService = null,
    ...serverOptions
  } = options;
  const app = Fastify({
    logger: serverOptions.logger ?? true,
    ...serverOptions,
  });

  app.register(cors, {
    origin: true,
  });

  app.register(multipart, {
    limits: {
      fileSize: 50 * 1024 * 1024, // 50MB
    },
  });

  app.register(healthRoutes, { checks: healthChecks });
  if (tenderService) app.register(tenderRoutes, { service: tenderService });
  if (companyService) app.register(companyRoutes, { service: companyService });
  if (analysisService) app.register(analysisRoutes, { service: analysisService });

  return app;
}
