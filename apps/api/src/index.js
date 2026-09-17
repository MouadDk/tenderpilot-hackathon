import { buildApp } from "./app.js";

const port = Number(process.env.API_PORT || 3000);
const host = process.env.HOST || "0.0.0.0";

const app = buildApp({
  logger: {
    level: process.env.LOG_LEVEL || "info",
  },
});

try {
  await app.listen({ port, host });
  console.log(`TenderPilot API listening on http://${host}:${port}`);
} catch (err) {
  app.log.error(err);
  process.exit(1);
}
