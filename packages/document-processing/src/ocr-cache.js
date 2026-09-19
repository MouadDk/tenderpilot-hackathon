const DEFAULT_TTL_SECONDS = 30 * 24 * 60 * 60;

/** One cache entry per page of a document, invalidated when the processor changes. */
export function ocrCacheKey({ documentHash, pageNumber, processorVersion }) {
  return `ocr:${processorVersion}:${documentHash}:page-${pageNumber}`;
}

/**
 * Only clean results are cached: a page read while an OCR engine was down, or
 * rejected as unreadable, is read again next time instead of staying wrong.
 */
export function isCacheableOcrResult(result) {
  return Boolean(result?.accepted) && !result.warnings?.some((warning) => warning.includes("_FAILED:"));
}

/**
 * Redis-backed OCR result cache. A cache failure never fails the extraction:
 * the page is simply read by the OCR again.
 */
export function createRedisOcrCache(redis, { ttlSeconds = DEFAULT_TTL_SECONDS } = {}) {
  return {
    async get(key) {
      try {
        const value = await redis.get(key);
        return value ? JSON.parse(value) : null;
      } catch {
        return null;
      }
    },
    async set(key, result) {
      try {
        await redis.set(key, JSON.stringify(result), "EX", ttlSeconds);
      } catch {
        // Best effort only.
      }
    },
  };
}
