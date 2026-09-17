import assert from "node:assert/strict";
import test from "node:test";
import {
  isAcceptableOcrResult,
  selectBestOcrResult,
  shouldTryFallback,
} from "../src/ocr-quality.js";

test("good primary OCR avoids the fallback", () => {
  const result = {
    engine: "paddleocr",
    confidence: 0.94,
    text: "Règlement de consultation pour la fourniture de services informatiques.",
  };
  assert.equal(isAcceptableOcrResult(result), true);
  assert.equal(shouldTryFallback(result), false);
});

test("low-confidence OCR triggers the fallback", () => {
  const result = {
    engine: "paddleocr",
    confidence: 0.2,
    text: "Texte incertain avec plusieurs caractères mais une confiance très faible.",
  };
  assert.equal(shouldTryFallback(result), true);
});

test("the strongest OCR attempt is selected", () => {
  const best = selectBestOcrResult([
    { engine: "paddleocr", confidence: 0.42, text: "résultat incomplet et bruité" },
    {
      engine: "tesseract",
      confidence: 0.91,
      text: "Le candidat doit fournir les attestations fiscales et sociales demandées.",
    },
  ]);
  assert.equal(best.engine, "tesseract");
  assert.match(best.text, /attestations fiscales/);
});
