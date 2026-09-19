import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createCanvas } from "@napi-rs/canvas";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { isCacheableOcrResult, ocrCacheKey } from "./ocr-cache.js";

export const DOCUMENT_PROCESSOR_VERSION = "pdfjs-ocr-3";
const pdfjsAssetsUrl = new URL("../node_modules/pdfjs-dist/", import.meta.url);
const cMapUrl = `${fileURLToPath(new URL("cmaps/", pdfjsAssetsUrl)).replaceAll("\\", "/")}/`;
const standardFontDataUrl = `${fileURLToPath(new URL("standard_fonts/", pdfjsAssetsUrl)).replaceAll("\\", "/")}/`;

function normalizePageText(items) {
  let text = "";
  for (const item of items) {
    if (!("str" in item) || !item.str) continue;
    text += item.str;
    text += item.hasEOL ? "\n" : " ";
  }
  return text.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

/**
 * Extracts embedded text while preserving PDF page boundaries.
 * Pages without useful embedded text are marked for the Step 4 OCR fallback.
 * @param {string} filePath
 */
async function renderPageToPng(page) {
  const viewport = page.getViewport({ scale: 2.5 });
  const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
  const context = canvas.getContext("2d");
  await page.render({ canvasContext: context, canvas, viewport }).promise;
  return canvas.toBuffer("image/png");
}

/** Reads only the page count, to size time limits before the (slow) extraction. */
export async function countPdfPages(filePath) {
  const loadingTask = getDocument({ data: new Uint8Array(await readFile(filePath)), cMapUrl, cMapPacked: true, standardFontDataUrl });
  try {
    return (await loadingTask.promise).numPages;
  } finally {
    await loadingTask.destroy();
  }
}

export async function extractPagesFromPdf(
  filePath,
  { ocrPipeline, ocrCache, documentHash, pageImageDirectory, relativeImageDirectory } = {},
) {
  const data = new Uint8Array(await readFile(filePath));
  const loadingTask = getDocument({
    data,
    cMapUrl,
    cMapPacked: true,
    standardFontDataUrl,
  });
  const document = await loadingTask.promise;
  const pages = [];

  try {
    for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
      const page = await document.getPage(pageNumber);
      const content = await page.getTextContent();
      const text = normalizePageText(content.items);
      const requiresOcr = text.length < 20;

      if (requiresOcr && ocrPipeline) {
        const image = await renderPageToPng(page);
        const imageChecksum = createHash("sha256").update(image).digest("hex");
        const imageFileName = "page-" + pageNumber + ".png";
        let pageImagePath;
        if (pageImageDirectory && relativeImageDirectory) {
          await mkdir(pageImageDirectory, { recursive: true });
          await writeFile(join(pageImageDirectory, imageFileName), image);
          pageImagePath = (relativeImageDirectory + "/" + imageFileName).replaceAll("\\", "/");
        }
        // The same PDF is read many times: the OCR result is cached per document page.
        const cacheKey = ocrCache && documentHash
          ? ocrCacheKey({ documentHash, pageNumber, processorVersion: DOCUMENT_PROCESSOR_VERSION })
          : null;
        const cached = cacheKey ? await ocrCache.get(cacheKey) : null;
        const result = cached ?? await ocrPipeline.recognize(image);
        if (cacheKey && !cached && isCacheableOcrResult(result)) await ocrCache.set(cacheKey, result);
        const engineWarnings = [
          ...(result.engine ? ["OCR_ENGINE:" + result.engine] : []),
          ...(cached ? ["OCR_CACHE:hit"] : []),
        ];
        const qualityWarnings = ["OCR_QUALITY:" + result.qualityScore.toFixed(3)];
        pages.push({
          pageNumber,
          extractionMethod: result.accepted ? "ocr" : "unreadable",
          status: result.accepted ? "processed" : "failed",
          text: result.text,
          confidence: result.confidence,
          pageImagePath,
          imageChecksum,
          processorVersion: DOCUMENT_PROCESSOR_VERSION,
          ocrAttempts: result.attempts,
          textRegions: result.textRegions ?? [],
          warnings: result.accepted
            ? [...engineWarnings, ...qualityWarnings, ...result.warnings]
            : ["OCR_REQUIRED", ...engineWarnings, ...qualityWarnings, ...result.warnings],
        });
      } else {
        pages.push({
          pageNumber,
          extractionMethod: requiresOcr ? "unreadable" : "text",
          status: requiresOcr ? "failed" : "processed",
          text,
          confidence: requiresOcr ? undefined : 1,
          processorVersion: DOCUMENT_PROCESSOR_VERSION,
          ocrAttempts: [],
          textRegions: [],
          warnings: requiresOcr ? ["OCR_REQUIRED"] : [],
        });
      }

      page.cleanup();
    }
  } finally {
    await loadingTask.destroy();
  }

  return pages;
}
