export function httpError(statusCode, message) {
  return Object.assign(new Error(message), { statusCode });
}

/** "queued", "running", or null when the job is absent, finished, or failed. */
export async function jobState(queue, jobId) {
  const job = await queue.getJob(jobId);
  if (!job) return null;
  const state = await job.getState();
  if (["waiting", "delayed", "prioritized"].includes(state)) return "queued";
  if (state === "active") return "running";
  return null;
}

/** Adds a job unless the same job is already waiting or running (no duplicate agent runs). */
export async function enqueueOnce(queue, name, data, jobId) {
  const existing = await queue.getJob(jobId);
  if (existing) {
    const state = await existing.getState();
    if (["active", "waiting", "delayed", "prioritized"].includes(state)) {
      return { jobId, status: state === "active" ? "running" : "queued", alreadyQueued: true };
    }
    await existing.remove();
  }
  await queue.add(name, data, { jobId, attempts: 2, backoff: { type: "exponential", delay: 3000 } });
  return { jobId, status: "queued", alreadyQueued: false };
}
