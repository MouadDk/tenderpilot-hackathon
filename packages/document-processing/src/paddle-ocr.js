export function createPaddleOcrClient({
  baseUrl = process.env.OCR_SERVICE_URL || "http://localhost:8081",
  timeoutMs = Number(process.env.OCR_TIMEOUT_MS || 120_000),
} = {}) {
  return {
    engine: "paddleocr",
    async recognize(image) {
      const body = new FormData();
      body.append("file", new Blob([image], { type: "image/png" }), "page.png");

      const response = await fetch(baseUrl + "/ocr", {
        method: "POST",
        body,
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!response.ok) {
        throw new Error("PaddleOCR returned HTTP " + response.status);
      }

      const result = await response.json();
      return {
        engine: "paddleocr",
        text: result.text,
        confidence: result.confidence,
        textRegions: result.regions ?? [],
      };
    },
  };
}
