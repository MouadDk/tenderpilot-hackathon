import { listReferenceProjects, listTenderPages } from "@tenderpilot/database";
import { searchCompanyKnowledge } from "./company-rag.js";
import { parseFrenchNumber } from "./cps-consistency.js";
import { createEmbeddingClient } from "./model-clients.js";
import { extractTenderObject } from "./writer-sections.js";

/**
 * Bonus « Comparer avec les derniers marchés attribués similaires ».
 *
 * The contracts already awarded to the company (its references) are the history we have:
 * no public award database is part of the subject. The code ranks them by sector, buyer,
 * object similarity (embeddings) and recency, then compares the tender's size and delay
 * with them. Every figure comes from the tender pages or the reference table; the model
 * writes nothing here.
 */

function flatten(text) {
  return String(text ?? "").replace(/[\s  ]+/g, " ").trim();
}

function normalize(text) {
  return String(text ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[’']/g, " ").replace(/\s+/g, " ").trim();
}

function firstMatch(pages, pattern) {
  for (const page of pages) {
    const found = flatten(page.text).match(pattern);
    if (found) return { page: page.pageNumber, match: found };
  }
  return null;
}

function amount(raw) {
  const value = parseFrenchNumber(raw);
  return value && value >= 1000 ? value : null;
}

/** The figures of the tender that can be compared: object, buyer, sector, size and delay. */
export function readTenderFigures(pages) {
  const readable = (pages ?? []).filter((page) => page.text);
  const buyer = firstMatch(readable, /Ma[iî]tre d['’]ouvrage\s+(?:est\s+)?([A-ZÀ-Ý][^,.;\n]{3,80}?)(?=\s+(?:Lieu|Estimation|Objet|dont|,|\.|Il\b)|$)/);
  const sector = firstMatch(readable, /r[ée]f[ée]rences?[^.]{0,120}?dans le secteur (?:de la |du |des |de l['’]|d['’])?([a-zàâçéèêëîïôûùüœ ]{3,40}?)(?=,|\.| ex[ée]cut| \d|\s{2}|$)/i);
  const ttc = firstMatch(readable, /Estimation (?:du march[ée]|des prestations)(?: :)? ?(\d[\d\s  ]*(?:[.,]\d{2})?) ?MAD TTC/i);
  const ht = firstMatch(readable, /Total HT(?: \(MAD\))? ?:? ?(\d[\d\s  ]*[.,]\d{2})/i);
  const delay = firstMatch(readable, /d[ée]lai (?:global )?d['’]ex[ée]cution(?: est fix[ée] [àa]| de| :)? (\d{1,3}|[a-zéè-]+) mois/i);
  const estimateHt = amount(ht?.match[1]) ?? (amount(ttc?.match[1]) ? Math.round(amount(ttc.match[1]) / 1.2) : null);
  return {
    object: extractTenderObject(readable) ?? null,
    buyer: buyer?.match[1].trim() ?? null,
    sector: sector?.match[1].trim() ?? null,
    estimateHt,
    estimatePage: ht?.page ?? ttc?.page ?? null,
    durationMonths: parseFrenchNumber(delay?.match[1]) || null,
    durationPage: delay?.page ?? null,
  };
}

function median(values) {
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function millions(value) {
  return `${new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 1 }).format(value / 1_000_000)} M MAD`;
}

const sameText = (left, right) => Boolean(left && right) && (normalize(left).includes(normalize(right)) || normalize(right).includes(normalize(left)));

/**
 * Ranks the company's past contracts against the tender and compares size and delay.
 * `similarities` maps a reference id to the embedding similarity of its text with the tender object.
 */
export function compareWithPastContracts({ figures, references, similarities = new Map(), pastProposals = [], currentYear = new Date().getFullYear(), limit = 5 }) {
  const ranked = references.map((reference) => {
    const sameSector = sameText(reference.sector, figures.sector);
    const sameBuyer = sameText(reference.client, figures.buyer);
    const similarity = similarities.get(reference.id) ?? 0;
    const recent = reference.startYear >= currentYear - 5;
    const reasons = [
      sameSector && `même secteur (${reference.sector})`,
      sameBuyer && "même maître d'ouvrage",
      similarity >= 0.35 && `objet proche (${Math.round(similarity * 100)} %)`,
      recent && `récent (${reference.startYear})`,
    ].filter(Boolean);
    const score = (sameSector ? 0.4 : 0) + (sameBuyer ? 0.2 : 0) + similarity * 0.4 + (recent ? 0.05 : 0);
    return { reference, sameSector, sameBuyer, similarity, score, reasons };
  })
    .filter((item) => item.sameSector || item.sameBuyer || item.similarity >= 0.35)
    // « Les derniers marchés » : at equal relevance, the most recent first.
    .sort((left, right) => right.score - left.score || right.reference.startYear - left.reference.startYear);

  const similar = ranked.slice(0, limit).map(({ reference, similarity, reasons, sameSector, sameBuyer }) => ({
    id: reference.id,
    client: reference.client,
    title: reference.title,
    sector: reference.sector,
    amountHtMad: reference.amountHtMad,
    startYear: reference.startYear,
    durationMonths: reference.durationMonths,
    hasCompletionCertificate: reference.hasCompletionCertificate,
    similarity: Math.round(similarity * 100) / 100,
    sameSector,
    sameBuyer,
    reasons,
  }));

  const benchmarks = [];
  const amounts = similar.map((item) => item.amountHtMad).filter((value) => value > 0);
  if (figures.estimateHt && amounts.length) {
    const largest = similar.reduce((best, item) => (item.amountHtMad > best.amountHtMad ? item : best), similar[0]);
    const ratio = figures.estimateHt / largest.amountHtMad;
    const range = `${millions(Math.min(...amounts))} à ${millions(Math.max(...amounts))}`;
    if (ratio > 1.5) {
      benchmarks.push({
        kind: "amount",
        level: "watch",
        message: `Le marché (${millions(figures.estimateHt)} HT) est ${new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 1 }).format(ratio)} fois plus gros que votre plus gros marché similaire (${largest.client}, ${millions(largest.amountHtMad)}) : capacité de production et trésorerie à vérifier.`,
      });
    } else if (figures.estimateHt < 0.5 * Math.min(...amounts)) {
      benchmarks.push({
        kind: "amount",
        level: "info",
        message: `Le marché (${millions(figures.estimateHt)} HT) est plus petit que vos marchés similaires (${range}) : vérifiez que la marge couvre le coût de la réponse.`,
      });
    } else {
      benchmarks.push({
        kind: "amount",
        level: "ok",
        message: `Le marché (${millions(figures.estimateHt)} HT) est dans la taille de vos marchés similaires (${range}, médiane ${millions(median(amounts))}).`,
      });
    }
  }
  const durations = similar.map((item) => item.durationMonths).filter((value) => value > 0);
  if (figures.durationMonths && durations.length) {
    const shortest = Math.min(...durations);
    const longest = Math.max(...durations);
    benchmarks.push(figures.durationMonths < shortest
      ? {
        kind: "duration",
        level: "watch",
        message: `Délai de ${figures.durationMonths} mois, plus court que tous vos marchés similaires (${shortest} à ${longest} mois) : planning serré, à renforcer dans la méthodologie.`,
      }
      : figures.durationMonths > longest ? {
        kind: "duration",
        level: "info",
        message: `Délai de ${figures.durationMonths} mois, plus long que tous vos marchés similaires (${shortest} à ${longest} mois) : prévoyez la disponibilité de l'équipe sur toute la durée.`,
      } : {
        kind: "duration",
        level: "ok",
        message: `Délai de ${figures.durationMonths} mois, cohérent avec vos marchés similaires (${shortest} à ${Math.max(...durations)} mois, médiane ${median(durations)}).`,
      });
  }
  const buyerReferences = references.filter((reference) => sameText(reference.client, figures.buyer));
  if (buyerReferences.length) {
    // The closest contract with this buyer, the most recent at equal similarity.
    const latest = buyerReferences.sort((left, right) =>
      (similarities.get(right.id) ?? 0) - (similarities.get(left.id) ?? 0) || right.startYear - left.startYear)[0];
    benchmarks.push({
      kind: "buyer",
      level: "ok",
      message: `Vous avez déjà travaillé pour ${latest.client} (${latest.title}, ${latest.startYear})${latest.hasCompletionCertificate ? ", avec une attestation de bonne exécution" : ""} : à mettre en avant dans le mémoire.`,
    });
  }
  const sectorReferences = similar.filter((item) => item.sameSector);
  if (figures.sector && sectorReferences.length && sectorReferences.every((item) => item.startYear < currentYear - 5)) {
    benchmarks.push({
      kind: "recency",
      level: "watch",
      message: `Vos marchés dans le secteur ${figures.sector} datent tous de plus de cinq ans : ils peuvent ne pas être retenus comme références récentes.`,
    });
  }
  if (figures.sector && !sectorReferences.length) {
    benchmarks.push({
      kind: "sector",
      level: "watch",
      message: `Aucun marché dans le secteur ${figures.sector} dans votre historique : la comparaison porte sur des marchés d'objet proche.`,
    });
  }

  return { tender: figures, similar, benchmarks, pastProposals };
}

/** « MÉMOIRE TECHNIQUE — Client Objet : L'objet. Marché exécuté… » → « Client — L'objet ». */
export function pastProposalName(title) {
  const [head, rest] = String(title ?? "").split(/\s+Objet\s*:\s*/i);
  const client = head.replace(/^M[ÉE]MOIRE TECHNIQUE\s*[—-]\s*/i, "").trim();
  const object = rest?.split(/\.\s/)[0]?.trim();
  return (object ? `${client} — ${object}` : client).slice(0, 140);
}

/** Loads the tender and the company history, measures object similarity, and compares. */
export async function compareTenderWithPastContracts({
  tenderId,
  pool,
  embeddingClient = createEmbeddingClient(),
  search = searchCompanyKnowledge,
}) {
  const [pages, references] = await Promise.all([listTenderPages(tenderId, pool), listReferenceProjects(pool)]);
  const figures = readTenderFigures(pages);
  const similarities = new Map();
  let pastProposals = [];
  if (figures.object && references.length) {
    const [referenceChunks, documentChunks] = await Promise.all([
      search(figures.object, { pool, embeddingClient, limit: Math.max(30, references.length * 2), sourceTypes: ["reference"], minimumSimilarity: 0 }),
      search(figures.object, { pool, embeddingClient, limit: 8, sourceTypes: ["document"], minimumSimilarity: 0.3 }),
    ]);
    for (const chunk of referenceChunks) {
      similarities.set(chunk.sourceId, Math.max(similarities.get(chunk.sourceId) ?? 0, chunk.similarity));
    }
    const seen = new Set();
    pastProposals = documentChunks
      .filter((chunk) => chunk.metadata?.kind === "past_proposal" && !seen.has(chunk.sourceId) && seen.add(chunk.sourceId))
      .slice(0, 2)
      .map((chunk) => ({ id: chunk.sourceId, label: pastProposalName(chunk.sourceTitle), similarity: Math.round(chunk.similarity * 100) / 100 }));
  }
  return compareWithPastContracts({ figures, references, similarities, pastProposals });
}
