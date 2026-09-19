import { closePool, migrate } from "@tenderpilot/database";
import { startWorker } from "./worker.js";

await migrate();
const runtime = await startWorker();
console.log("TenderPilot workers and Orchestrator are ready");

async function shutdown() {
  await runtime.close();
  await closePool();
  process.exit(0);
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
