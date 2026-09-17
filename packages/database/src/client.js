import pg from "pg";

const { Pool } = pg;

/** @type {pg.Pool | null} */
let defaultPool = null;

/**
 * Creates and returns a PostgreSQL connection pool.
 * @param {pg.PoolConfig} [config]
 * @returns {pg.Pool}
 */
export function createPool(config = {}) {
  const connectionString =
    config.connectionString ||
    process.env.DATABASE_URL ||
    `postgresql://${process.env.POSTGRES_USER || "tenderpilot"}:${process.env.POSTGRES_PASSWORD || "change-me-locally"}@${process.env.POSTGRES_HOST || "localhost"}:${process.env.POSTGRES_PORT || "5432"}/${process.env.POSTGRES_DB || "tenderpilot"}`;

  return new Pool({
    connectionString,
    max: 10,
    idleTimeoutMillis: 30000,
    ...config,
  });
}

/**
 * Returns the default singleton PostgreSQL pool.
 * @returns {pg.Pool}
 */
export function getPool() {
  if (!defaultPool) {
    defaultPool = createPool();
  }
  return defaultPool;
}

/**
 * Closes the singleton pool if active.
 * @returns {Promise<void>}
 */
export async function closePool() {
  if (defaultPool) {
    await defaultPool.end();
    defaultPool = null;
  }
}
