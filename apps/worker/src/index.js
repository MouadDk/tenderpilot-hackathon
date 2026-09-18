import { closePool, migrate } from "@tenderpilot/database";
import { startWorker } from "./worker.js";

await migrate();
const runtime = startWorker();
console.log("TenderPilot extraction and AI analysis workers are ready");

async function shutdown() {
  await runtime.close();
  await closePool();
  process.exit(0);
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
