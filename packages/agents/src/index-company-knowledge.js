import { closePool, getPool, migrate } from "@tenderpilot/database";
import { indexCompanyKnowledge } from "./company-rag.js";

const pool = getPool();
try {
  await migrate(pool);
  const result = await indexCompanyKnowledge({ pool });
  console.log(JSON.stringify(result, null, 2));
} finally {
  await closePool();
}
