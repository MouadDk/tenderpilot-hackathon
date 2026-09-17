const MINIMUM_TEXT_LENGTH = 20;
export const OCR_ACCEPTANCE_SCORE = 0.58;
export const OCR_FALLBACK_SCORE = 0.72;

export function normalizeOcrText(value) {
  return String(value ?? "")
    .replace(/\r\n/g, "\n")
    .replace(/[ \t]+/g, " ")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function clamp(value) {
  return Math.min(1, Math.max(0, Number(value) || 0));
}

export function scoreOcrResult(result) {
  const text = normalizeOcrText(result.text);
  if (!text) return 0;

  const confidence = clamp(result.confidence);
  const characters = [...text];
  const readableCharacters = characters.filter((character) =>
    /[\p{L}\p{N}\p{P}\p{Z}\n]/u.test(character),
  ).length;
  const readability = readableCharacters / characters.length;
  const coverage = Math.min(1, characters.length / 300);
  const words = text.split(/\s+/).filter((word) => /[\p{L}\p{N}]{2,}/u.test(word));
  const wordCoverage = Math.min(1, words.length / 45);

  return clamp(
    confidence * 0.55 +
      readability * 0.2 +
      coverage * 0.15 +
      wordCoverage * 0.1,
  );
}

export function isAcceptableOcrResult(result) {
  const text = normalizeOcrText(result.text);
  return text.length >= MINIMUM_TEXT_LENGTH && scoreOcrResult(result) >= OCR_ACCEPTANCE_SCORE;
}

export function shouldTryFallback(result) {
  return !isAcceptableOcrResult(result) || scoreOcrResult(result) < OCR_FALLBACK_SCORE;
}

export function selectBestOcrResult(results) {
  return results
    .filter((result) => result && normalizeOcrText(result.text))
    .map((result) => ({
      ...result,
      text: normalizeOcrText(result.text),
      qualityScore: scoreOcrResult(result),
    }))
    .sort((left, right) => right.qualityScore - left.qualityScore)[0];
}
