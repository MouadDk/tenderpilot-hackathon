import Fastify from "fastify";
import cors from "@fastify/cors";
import multipart from "@fastify/multipart";
import { MAX_UPLOAD_MB } from "./services/tenders.js";
import healthRoutes from "./routes/health.js";
import tenderRoutes from "./routes/tenders.js";
import companyRoutes from "./routes/company.js";
import analysisRoutes from "./routes/analysis.js";
import knowledgeRoutes from "./routes/knowledge.js";
import qualificationRoutes from "./routes/qualification.js";
import proposalRoutes from "./routes/proposals.js";
import complianceRoutes from "./routes/compliance.js";
import pipelineRoutes from "./routes/pipeline.js";

/**
 * Builds and configures the Fastify application instance.
 * @param {import("fastify").FastifyServerOptions} [options]
 * @returns {import("fastify").FastifyInstance}
 */
export function buildApp(options = {}) {
  const {
    healthChecks = { postgres: async () => {}, redis: async () => {}, ocr: async () => {} },
    aiConfiguration = undefined,
    tenderService = null,
    companyService = null,
    analysisService = null,
    knowledgeService = null,
    qualificationService = null,
    proposalService = null,
    complianceService = null,
    pipelineService = null,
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
      fileSize: MAX_UPLOAD_MB * 1024 * 1024,
    },
  });

  app.register(healthRoutes, { checks: healthChecks, aiConfiguration });
  if (tenderService) app.register(tenderRoutes, { service: tenderService });
  if (companyService) app.register(companyRoutes, { service: companyService });
  if (analysisService) app.register(analysisRoutes, { service: analysisService });
  if (knowledgeService) app.register(knowledgeRoutes, { service: knowledgeService });
  if (qualificationService) app.register(qualificationRoutes, { service: qualificationService });
  if (proposalService) app.register(proposalRoutes, { service: proposalService });
  if (complianceService) app.register(complianceRoutes, { service: complianceService });
  if (pipelineService) app.register(pipelineRoutes, { service: pipelineService });

  return app;
}
