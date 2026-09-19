import assert from "node:assert/strict";
import test from "node:test";
import { createRedisOcrCache, isCacheableOcrResult, ocrCacheKey } from "../src/ocr-cache.js";

function fakeRedis() {
  const store = new Map();
  return {
    store,
    async get(key) {
      return store.get(key) ?? null;
    },
    async set(key, value, mode, ttl) {
      store.set(key, value);
      this.lastTtl = { mode, ttl };
    },
  };
}

test("the key identifies one page of one document for one processor version", () => {
  const key = ocrCacheKey({ documentHash: "abc", pageNumber: 3, processorVersion: "pdfjs-ocr-3" });
  assert.equal(key, "ocr:pdfjs-ocr-3:abc:page-3");
  assert.notEqual(key, ocrCacheKey({ documentHash: "abc", pageNumber: 4, processorVersion: "pdfjs-ocr-3" }));
  assert.notEqual(key, ocrCacheKey({ documentHash: "abc", pageNumber: 3, processorVersion: "pdfjs-ocr-4" }));
});

test("a cached result is returned as stored, with an expiry", async () => {
  const redis = fakeRedis();
  const cache = createRedisOcrCache(redis);
  const result = { accepted: true, text: "Attestation fiscale", engine: "paddleocr", warnings: [] };
  await cache.set("k", result);
  assert.deepEqual(await cache.get("k"), result);
  assert.equal(redis.lastTtl.mode, "EX");
  assert.ok(redis.lastTtl.ttl > 0);
  assert.equal(await cache.get("missing"), null);
});

test("a Redis failure never fails the extraction", async () => {
  const broken = {
    async get() {
      throw new Error("Redis down");
    },
    async set() {
      throw new Error("Redis down");
    },
  };
  const cache = createRedisOcrCache(broken);
  assert.equal(await cache.get("k"), null);
  await cache.set("k", { accepted: true });
});

test("only clean results are cached", () => {
  assert.equal(isCacheableOcrResult({ accepted: true, warnings: [] }), true);
  assert.equal(isCacheableOcrResult({ accepted: true, warnings: ["OCR_FALLBACK_USED"] }), true);
  assert.equal(isCacheableOcrResult({ accepted: false, warnings: ["OCR_LOW_QUALITY"] }), false);
  assert.equal(isCacheableOcrResult({ accepted: true, warnings: ["OCR_PADDLEOCR_FAILED:offline"] }), false);
});
