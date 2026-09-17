import assert from "node:assert/strict";
import test from "node:test";
import { createOcrPipeline } from "../src/ocr-pipeline.js";

function client(engine, result) {
  return {
    engine,
    calls: 0,
    async recognize() {
      this.calls += 1;
      if (result instanceof Error) throw result;
      return { engine, ...result };
    },
  };
}

test("fallback runs after a weak primary result and the best result wins", async () => {
  const primary = client("paddleocr", {
    confidence: 0.2,
    text: "Résultat primaire faible et incomplet.",
  });
  const fallback = client("tesseract", {
    confidence: 0.93,
    text: "Le candidat doit produire une attestation fiscale valide et vérifiable.",
  });
  const pipeline = createOcrPipeline({ primary, fallback });

  const result = await pipeline.recognize(Buffer.from("image"));

  assert.equal(fallback.calls, 1);
  assert.equal(result.accepted, true);
  assert.equal(result.engine, "tesseract");
  assert.equal(result.attempts.length, 2);
  assert.ok(result.warnings.includes("OCR_FALLBACK_USED"));
});

test("fallback runs when the primary engine is unavailable", async () => {
  const primary = client("paddleocr", new Error("offline"));
  const fallback = client("tesseract", {
    confidence: 0.95,
    text: "Le présent marché concerne des prestations de sécurité informatique.",
  });
  const pipeline = createOcrPipeline({ primary, fallback });

  const result = await pipeline.recognize(Buffer.from("image"));

  assert.equal(result.engine, "tesseract");
  assert.equal(result.accepted, true);
  assert.match(result.warnings.join(" "), /PADDLEOCR_FAILED/);
});
