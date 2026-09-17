import {
  isAcceptableOcrResult,
  scoreOcrResult,
  selectBestOcrResult,
  shouldTryFallback,
} from "./ocr-quality.js";
import { createPaddleOcrClient } from "./paddle-ocr.js";
import { createTesseractOcrClient } from "./tesseract-ocr.js";

function failureWarning(engine, error) {
  const message = String(error?.message || error).replace(/\s+/g, " ").slice(0, 180);
  return "OCR_" + engine.toUpperCase() + "_FAILED:" + message;
}

export function createOcrPipeline({
  primary = createPaddleOcrClient(),
  fallback = createTesseractOcrClient(),
} = {}) {
  return {
    async recognize(image) {
      const attempts = [];
      const warnings = [];

      try {
        attempts.push(await primary.recognize(image));
      } catch (error) {
        warnings.push(failureWarning(primary.engine, error));
      }

      if (!attempts[0] || shouldTryFallback(attempts[0])) {
        warnings.push("OCR_FALLBACK_USED");
        try {
          attempts.push(await fallback.recognize(image));
        } catch (error) {
          warnings.push(failureWarning(fallback.engine, error));
        }
      }

      const best = selectBestOcrResult(attempts);
      const attemptSummary = attempts.map((attempt) => ({
        engine: attempt.engine,
        confidence: attempt.confidence,
        qualityScore: scoreOcrResult(attempt),
        accepted: isAcceptableOcrResult(attempt),
      }));
      if (!best || !isAcceptableOcrResult(best)) {
        return {
          accepted: false,
          text: best?.text || "",
          confidence: best?.confidence,
          qualityScore: best?.qualityScore || 0,
          engine: best?.engine,
          attempts: attemptSummary,
          warnings: [...warnings, "OCR_LOW_QUALITY"],
        };
      }

      return {
        accepted: true,
        ...best,
        attempts: attemptSummary,
        warnings,
      };
    },
    async close() {
      await Promise.allSettled([primary.close?.(), fallback.close?.()]);
    },
  };
}
