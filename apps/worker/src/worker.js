/**
 * Initializes worker listeners and background job handlers.
 */
export function startWorker() {
  const redisHost = process.env.REDIS_HOST || "localhost";
  const redisPort = Number(process.env.REDIS_PORT || 6379);

  console.log(`TenderPilot background worker configured for Redis at ${redisHost}:${redisPort}`);
  return {
    status: "ready",
    redis: { host: redisHost, port: redisPort },
  };
}
