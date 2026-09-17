import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";

export const DOCUMENT_PROCESSOR_VERSION = "pdfjs-1";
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
export async function extractPagesFromPdf(filePath) {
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

      pages.push({
        pageNumber,
        extractionMethod: requiresOcr ? "unreadable" : "text",
        status: requiresOcr ? "failed" : "processed",
        text,
        confidence: requiresOcr ? undefined : 1,
        warnings: requiresOcr ? ["OCR_REQUIRED"] : [],
      });

      page.cleanup();
    }
  } finally {
    await loadingTask.destroy();
  }

  return pages;
}
