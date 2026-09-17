import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import Tesseract from "tesseract.js";

export function createTesseractOcrClient({
  languages = ["fra", "eng"],
  cachePath = process.env.OCR_CACHE_DIR || resolve("data/ocr-cache"),
} = {}) {
  let workerPromise;

  async function getWorker() {
    if (!workerPromise) {
      workerPromise = mkdir(cachePath, { recursive: true }).then(() =>
        Tesseract.createWorker(languages, undefined, {
          cachePath,
        }),
      );
    }
    return workerPromise;
  }

  return {
    engine: "tesseract",
    async recognize(image) {
      const worker = await getWorker();
      const { data } = await worker.recognize(image, { rotateAuto: true });
      return {
        engine: "tesseract",
        text: data.text,
        confidence: Math.max(0, Math.min(1, Number(data.confidence || 0) / 100)),
      };
    },
    async close() {
      if (workerPromise) {
        const worker = await workerPromise;
        await worker.terminate();
      }
    },
  };
}
