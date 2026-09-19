import { buildApp } from "./app.js";
import { migrate } from "@tenderpilot/database";
import { createApiInfrastructure } from "./infrastructure.js";

const port = Number(process.env.API_PORT || 3000);
const host = process.env.HOST || "0.0.0.0";

const infrastructure = createApiInfrastructure();
await migrate(infrastructure.pool);

const app = buildApp({
  logger: {
    level: process.env.LOG_LEVEL || "info",
  },
  healthChecks: infrastructure.healthChecks,
  tenderService: infrastructure.tenderService,
  companyService: infrastructure.companyService,
  analysisService: infrastructure.analysisService,
  knowledgeService: infrastructure.knowledgeService,
  qualificationService: infrastructure.qualificationService,
  proposalService: infrastructure.proposalService,
  complianceService: infrastructure.complianceService,
  pipelineService: infrastructure.pipelineService,
});

app.addHook("onClose", () => infrastructure.close());

try {
  await app.listen({ port, host });
  console.log(`TenderPilot API listening on http://${host}:${port}`);
} catch (err) {
  app.log.error(err);
  process.exit(1);
}
