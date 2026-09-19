import React, { useEffect, useRef } from "react";

/**
 * Locating a quoted passage inside a page, for both kinds of pages:
 *
 * - a scanned page has an image and one polygon per OCR line, so the quote is boxed
 *   directly on the scan (see `citationRegions`);
 * - a page with a text layer has neither image nor line positions, so the quote is
 *   highlighted inside the extracted text instead (see `findCitationRange`).
 *
 * Either way the user sees the same yellow highlight, and it is always the text the
 * citation was verified against — never a guess.
 */

export function normalizeMatchText(value) {
  return String(value || "")
    .normalize("NFKC")
    .replace(/[’‘`]/g, "'")
    .replace(/\s+/g, " ")
    .trim()
    .toLocaleLowerCase("fr");
}

/** Normalizes while remembering where each kept character came from in the original text. */
function normalizeWithMap(value) {
  const source = String(value || "").normalize("NFKC");
  let out = "";
  const map = [];
  let pendingSpace = false;
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index].replace(/[’‘`]/, "'");
    if (/\s/.test(char)) {
      pendingSpace = out.length > 0;
      continue;
    }
    if (pendingSpace) {
      out += " ";
      map.push(index);
      pendingSpace = false;
    }
    out += char.toLocaleLowerCase("fr");
    map.push(index);
  }
  return { text: out, map };
}

/**
 * Where the quote sits in the page text: exact match first, then a whitespace- and
 * apostrophe-insensitive match, because a PDF text layer often breaks lines inside a
 * sentence. Returns null rather than highlighting the wrong passage.
 */
export function findCitationRange(text, citation) {
  if (!text || !citation) return null;
  const exact = text.indexOf(citation);
  if (exact >= 0) return { start: exact, end: exact + citation.length };

  const haystack = normalizeWithMap(text);
  const needle = normalizeMatchText(citation);
  if (!needle) return null;
  const found = haystack.text.indexOf(needle);
  if (found < 0) return null;
  const start = haystack.map[found];
  const lastIndex = haystack.map[found + needle.length - 1];
  if (start === undefined || lastIndex === undefined) return null;
  return { start, end: lastIndex + 1 };
}

/** The page text with the quoted passage highlighted and scrolled into view. */
export function CitationText({ text, citation, emptyLabel = "Aucun texte lisible sur cette page." }) {
  const markRef = useRef(null);
  useEffect(() => {
    markRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [citation, text]);

  if (!text) return emptyLabel;
  const range = findCitationRange(text, citation);
  if (!range) return text;
  return (
    <>
      {text.slice(0, range.start)}
      <mark ref={markRef} className="citation-text-highlight">{text.slice(range.start, range.end)}</mark>
      {text.slice(range.end)}
    </>
  );
}

/** The OCR lines covered by the quote, used to draw boxes over a scanned page. */
export function citationRegions(regions, citation) {
  const needle = normalizeMatchText(citation);
  if (!needle) return [];
  return (regions ?? []).filter((region) => {
    const line = normalizeMatchText(region.text);
    if (line.length < 4) return false;
    if (needle.includes(line) || line.includes(needle)) return true;
    const words = line.split(" ").filter((word) => word.length > 2);
    const matching = words.filter((word) => needle.includes(word)).length;
    return words.length >= 3 && matching / words.length >= 0.7;
  });
}
