import { createHash } from "node:crypto";

/**
 * Bonus « Détecter les contradictions internes du CPS lui-même ».
 *
 * Two layers, same principle as the rest of the pipeline (the AI proposes, the code decides):
 * 1. Deterministic checks read the key figures a CPS repeats in several places (execution
 *    delay, provisional deposit, estimate vs price schedule, grading grid, project manager
 *    experience, deadline vs public session) and compare them. Quotes are verbatim.
 * 2. The reasoning model proposes other contradictions between extracted requirements; the
 *    code keeps one only if both requirements exist, talk about the same subject and state
 *    different values (or opposite permissions). Kept model findings are marked « à confirmer ».
 * A consistent CPS produces nothing: no contradiction is better than an invented one.
 */

const UNITS = {
  zero: 0, un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, sept: 7, huit: 8, neuf: 9,
  dix: 10, onze: 11, douze: 12, treize: 13, quatorze: 14, quinze: 15, seize: 16,
  vingt: 20, trente: 30, quarante: 40, cinquante: 50, soixante: 60, cent: 100, cents: 100, mille: 1000,
};

/** « dix-huit » → 18, « quatre-vingt-cinq » → 85, « 12 » → 12; null when not a number. */
export function parseFrenchNumber(raw) {
  const text = String(raw ?? "").trim().toLowerCase();
  if (!text) return null;
  if (/^\d[\d\s  ]*(?:[.,]\d+)?$/.test(text)) return Number(text.replace(/[\s  ]/g, "").replace(",", "."));
  const words = text.replace(/quatre[- ]vingts?/g, "quatrevingt").split(/[-\s]+/).filter((word) => word && word !== "et");
  if (!words.length) return null;
  let total = 0;
  let current = 0;
  for (const word of words) {
    if (word === "quatrevingt") current += 80;
    else if (word === "cent" || word === "cents") current = (current || 1) * 100;
    else if (word === "mille") { total += (current || 1) * 1000; current = 0; }
    else if (word in UNITS) current += UNITS[word];
    else return null;
  }
  return total + current;
}

const NUMBER = String.raw`(\d[\d\s  ]*(?:[.,]\d+)?|[a-zéè]+(?:[-\s](?:et[-\s])?[a-zéè]+){0,3})`;

function flatten(text) {
  return String(text ?? "").replace(/[\s  ]+/g, " ").trim();
}

/** Every match of `pattern` on every page, with the verbatim quote and the parsed value. */
function occurrences(pages, pattern, { valueGroup = 1 } = {}) {
  const found = [];
  for (const page of pages) {
    const text = flatten(page.text);
    for (const match of text.matchAll(pattern)) {
      const value = parseFrenchNumber(match[valueGroup]);
      if (value === null || Number.isNaN(value)) continue;
      found.push({
        page: page.pageNumber,
        quote: match[0].trim(),
        value,
        match,
        before: text.slice(Math.max(0, match.index - 40), match.index),
        after: text.slice(match.index + match[0].length, match.index + match[0].length + 50),
      });
    }
  }
  return found;
}

// Amounts in a price table: a header such as « Total HT (MAD) 1 » is not an amount.
const amounts = (items) => items.filter((item) => item.value >= 1000);

function formatNumber(value) {
  return new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 2 }).format(value).replace(/ /g, " ");
}

function contradiction({ subject, message, question, sources, detectedBy = "code", confidence = 1 }) {
  const id = createHash("sha1").update(`${subject}|${sources.map((item) => `${item.page}:${item.quote}`).join("|")}`).digest("hex").slice(0, 12);
  return { id, subject, message, question, detectedBy, confidence, sources: sources.map(({ page, quote }) => ({ page, quote })) };
}

/** Distinct values of one figure stated in several places → one contradiction. */
function differingValues(items, { subject, unit, tolerance = 0, question }) {
  if (items.length < 2) return [];
  const first = items[0];
  const other = items.find((item) => Math.abs(item.value - first.value) > tolerance * Math.max(1, Math.abs(first.value)));
  if (!other) return [];
  return [contradiction({
    subject,
    message: `${subject} : ${formatNumber(first.value)} ${unit} page ${first.page}, mais ${formatNumber(other.value)} ${unit} page ${other.page}.`,
    question: question(first, other),
    sources: [first, other],
  })];
}

function checkExecutionDelay(pages) {
  // A delay per lot, phase or milestone is not the global delay.
  const delays = occurrences(pages, new RegExp(String.raw`d[ée]lai (?:global )?d['’]ex[ée]cution(?: est fix[ée] [àa]| de| :)? ${NUMBER} mois`, "gi"))
    .filter((item) => !/\b(lots?|tranches?|phases?|jalons?|partiels?)\b/i.test(`${item.before.slice(-25)} ${item.after.slice(0, 40)}`));
  const found = differingValues(delays, {
    subject: "Délai d'exécution",
    unit: "mois",
    question: (first, other) => `Le délai d'exécution est indiqué à ${first.value} mois (page ${first.page}) et à ${other.value} mois (page ${other.page}). Quel délai fait foi ?`,
  });
  if (found.length || !delays.length) return found;
  // The execution schedule must end within the contractual delay.
  const milestones = occurrences(pages, /(?:R[ée]ception provisoire|JF)\b[^.\n]{0,60}?M\s?\+\s?(\d{1,2})\b/gi);
  const last = milestones.sort((left, right) => right.value - left.value)[0];
  const delay = delays[0];
  if (last && last.value > delay.value) {
    found.push(contradiction({
      subject: "Planning et délai d'exécution",
      message: `Le planning prévoit la réception provisoire à M+${last.value} (page ${last.page}), au-delà du délai d'exécution de ${delay.value} mois (page ${delay.page}).`,
      question: `Le planning prévisionnel se termine à M+${last.value} alors que le délai d'exécution est de ${delay.value} mois. Lequel faut-il respecter ?`,
      sources: [delay, last],
    }));
  }
  return found;
}

function checkProvisionalDeposit(pages) {
  const deposits = amounts(occurrences(pages, /cautionnement provisoire(?: est fix[ée] [àa]| :)? ?(\d[\d\s  ]*(?:[.,]\d{2})?) ?(?:MAD|dirhams|DH)/gi));
  return differingValues(deposits, {
    subject: "Cautionnement provisoire",
    unit: "MAD",
    tolerance: 0.001,
    question: (first, other) => `Le cautionnement provisoire est de ${formatNumber(first.value)} MAD page ${first.page} et de ${formatNumber(other.value)} MAD page ${other.page}. Quel montant faut-il constituer ?`,
  });
}

function checkEstimate(pages) {
  const estimates = amounts(occurrences(pages, /Estimation (?:du march[ée]|des prestations)(?: :)? ?(\d[\d\s  ]*(?:[.,]\d{2})?) ?MAD TTC/gi));
  const schedules = amounts(occurrences(pages, /Total TTC(?: \(MAD\))? ?:? ?(\d[\d\s  ]*(?:[.,]\d{2})?)/gi));
  const found = [];
  const estimate = estimates[0];
  const schedule = schedules[0];
  // Rounded unit prices move the total by a few dirhams: only a real gap (> 1 %) counts.
  if (estimate && schedule && Math.abs(estimate.value - schedule.value) > 0.01 * estimate.value) {
    found.push(contradiction({
      subject: "Estimation et bordereau des prix",
      message: `L'estimation du marché est de ${formatNumber(estimate.value)} MAD TTC (page ${estimate.page}), mais le bordereau des prix totalise ${formatNumber(schedule.value)} MAD TTC (page ${schedule.page}).`,
      question: `L'estimation (${formatNumber(estimate.value)} MAD TTC) et le total du détail estimatif (${formatNumber(schedule.value)} MAD TTC) diffèrent. Quel montant sert de référence ?`,
      sources: [estimate, schedule],
    }));
  }
  const excluding = amounts(occurrences(pages, /Total HT(?: \(MAD\))? ?:? ?(\d[\d\s  ]*(?:[.,]\d{2})?)/gi))[0];
  if (excluding && schedule && Math.abs(excluding.value * 1.2 - schedule.value) > 0.01 * schedule.value) {
    found.push(contradiction({
      subject: "Calcul du bordereau des prix",
      message: `Le total HT (${formatNumber(excluding.value)} MAD, page ${excluding.page}) majoré de la TVA à 20 % ne donne pas le total TTC annoncé (${formatNumber(schedule.value)} MAD, page ${schedule.page}).`,
      question: "Le total TTC du bordereau des prix ne correspond pas au total HT majoré de la TVA. Pouvez-vous confirmer les montants ?",
      sources: [excluding, schedule],
    }));
  }
  return found;
}

function checkProjectManager(pages) {
  const table = occurrences(pages, /Chef de projet\s+(\d{1,2})\s+(\d{1,2})\s+ans/gi, { valueGroup: 2 });
  const clauses = occurrences(pages, new RegExp(String.raw`chef de projet justifiant d['’](?:au moins|un minimum de) ${NUMBER} (?:ann[ée]es|ans)`, "gi"));
  return differingValues([...table, ...clauses], {
    subject: "Expérience du chef de projet",
    unit: "ans",
    question: (first, other) => `L'expérience minimale du chef de projet est de ${first.value} ans page ${first.page} et de ${other.value} ans page ${other.page}. Quel minimum s'applique ?`,
  });
}

/** Grading grid: the rows must add up to the announced total and to the technical total. */
function checkGradingGrid(pages) {
  const found = [];
  for (const page of pages) {
    const lines = String(page.text ?? "").split(/\n/);
    const header = lines.findIndex((line) => /Crit[èe]re\s+.*Points\s*/i.test(line));
    if (header < 0) continue;
    const rows = [];
    for (const line of lines.slice(header).map((item) => item.replace(/^.*Points\s+(?=\S)/i, ""))) {
      const row = line.match(/^(.{3,}?)\s{2,}.*?\s(\d{1,3})\s*$/);
      if (!row) {
        if (rows.length) break;
        continue;
      }
      rows.push({ label: row[1].trim(), points: Number(row[2]), quote: flatten(line) });
    }
    if (rows.length < 2) continue;
    const allText = flatten(pages.map((item) => item.text).join(" "));
    const total = rows.reduce((sum, row) => sum + row.points, 0);
    const announced = allText.match(new RegExp(String.raw`not[ée]es sur ${NUMBER} points`, "i"));
    const announcedTotal = parseFrenchNumber(announced?.[1]);
    const grid = { page: page.pageNumber, quote: rows.map((row) => `${row.label} ${row.points}`).join(" ; ") };
    if (announcedTotal && total !== announcedTotal) {
      const announcedPage = pages.find((item) => flatten(item.text).includes(announced[0]))?.pageNumber ?? page.pageNumber;
      found.push(contradiction({
        subject: "Grille de notation",
        message: `Les offres sont notées sur ${announcedTotal} points (page ${announcedPage}), mais les critères de la grille totalisent ${total} points (page ${page.pageNumber}).`,
        question: `La grille de notation totalise ${total} points alors que les offres sont notées sur ${announcedTotal}. Pouvez-vous corriger la pondération ?`,
        sources: [{ page: announcedPage, quote: announced[0] }, grid],
      }));
    }
    const technicalTotal = allText.match(new RegExp(String.raw`sur les ${NUMBER} points techniques`, "i"));
    const technical = parseFrenchNumber(technicalTotal?.[1]);
    const technicalSum = rows.filter((row) => !/prix|financi/i.test(row.label)).reduce((sum, row) => sum + row.points, 0);
    if (technical && technicalSum !== technical) {
      const technicalPage = pages.find((item) => flatten(item.text).includes(technicalTotal[0]))?.pageNumber ?? page.pageNumber;
      found.push(contradiction({
        subject: "Seuil de la note technique",
        message: `Le seuil éliminatoire est calculé sur ${technical} points techniques (page ${technicalPage}), mais les critères techniques de la grille totalisent ${technicalSum} points (page ${page.pageNumber}).`,
        question: `Le seuil technique porte sur ${technical} points alors que les critères techniques totalisent ${technicalSum} points. Sur quelle base le seuil sera-t-il appliqué ?`,
        sources: [{ page: technicalPage, quote: technicalTotal[0] }, grid],
      }));
    }
    break;
  }
  return found;
}

function parseDate(day, month, year, hour = "0", minute = "0") {
  return new Date(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute)).getTime();
}

// OCR writes « à10h00 » or « à 10 h »: spaces around the time are optional.
const DATE_TIME = String.raw`(\d{2})\/(\d{2})\/(\d{4})(?: ?[àa] ?(\d{1,2}) ?h ?(\d{2})?)?`;

function datedItem(item) {
  const [, day, month, year, hour, minute] = item.match;
  return { ...item, hasTime: hour !== undefined, time: parseDate(day, month, year, hour, minute), day: parseDate(day, month, year) };
}

/** The bids must be received before they are opened in public session. */
function checkDeadlines(pages) {
  const sessions = occurrences(pages, new RegExp(String.raw`s[ée]ance (?:publique|d['’]ouverture des plis)[^0-9]{0,30}${DATE_TIME}`, "gi")).map(datedItem);
  const deadlines = occurrences(pages, new RegExp(String.raw`(?:parvenir|d[ée]pos[ée]s?)[^.]{0,80}?au plus tard le ${DATE_TIME}`, "gi")).map(datedItem);
  const found = [];
  const session = sessions[0];
  const otherSession = sessions.find((item) => item.day !== session?.day);
  if (session && otherSession) {
    found.push(contradiction({
      subject: "Date de la séance publique",
      message: `La séance publique est fixée au ${session.match[1]}/${session.match[2]}/${session.match[3]} page ${session.page}, et au ${otherSession.match[1]}/${otherSession.match[2]}/${otherSession.match[3]} page ${otherSession.page}.`,
      question: "Deux dates différentes sont indiquées pour la séance d'ouverture des plis. Laquelle est la bonne ?",
      sources: [session, otherSession],
    }));
  }
  const deadline = deadlines[0];
  // Without both times, only a later day is a contradiction.
  const late = session && deadline && (session.hasTime && deadline.hasTime ? deadline.time > session.time : deadline.day > session.day);
  if (late) {
    found.push(contradiction({
      subject: "Date limite de dépôt",
      message: `Les plis peuvent être déposés jusqu'au ${deadline.match[1]}/${deadline.match[2]}/${deadline.match[3]} (page ${deadline.page}), après la séance d'ouverture des plis (page ${session.page}).`,
      question: "La date limite de dépôt est postérieure à la séance d'ouverture des plis. Quelle est la date limite de dépôt applicable ?",
      sources: [deadline, session],
    }));
  }
  return found;
}

/** Deterministic contradictions found in the page text; empty for a consistent document. */
export function findDeterministicContradictions(pages) {
  const readable = (pages ?? []).filter((page) => page.text && page.extractionMethod !== "unreadable");
  return [
    ...checkExecutionDelay(readable),
    ...checkProvisionalDeposit(readable),
    ...checkEstimate(readable),
    ...checkProjectManager(readable),
    ...checkGradingGrid(readable),
    ...checkDeadlines(readable),
  ];
}

const STOPWORDS = new Set([
  "dans", "pour", "avec", "sans", "leur", "leurs", "cette", "celui", "celle", "doit", "doivent", "sont", "être", "etre",
  "titulaire", "concurrent", "marche", "marché", "presente", "présente", "present", "présent", "article", "moins", "plus",
  "entre", "selon", "ainsi", "toute", "toutes", "tous", "chaque", "compter", "partir", "après", "apres", "avant",
]);

function normalize(text) {
  return String(text ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

function keywords(text) {
  return new Set(normalize(text).split(/[^a-z0-9]+/).filter((word) => word.length >= 5 && !STOPWORDS.has(word)));
}

/** Numbers (digits or French words) and dates stated in a passage. */
export function statedValues(text) {
  const values = new Set();
  const flat = normalize(text);
  for (const match of flat.matchAll(/\d{1,2}\/\d{1,2}\/\d{4}/g)) values.add(match[0]);
  for (const match of flat.replace(/\d{1,2}\/\d{1,2}\/\d{4}/g, " ").matchAll(/\d[\d\s]*(?:[.,]\d+)?/g)) {
    const value = Number(match[0].replace(/\s/g, "").replace(",", "."));
    if (!Number.isNaN(value)) values.add(String(value));
  }
  for (const match of flat.matchAll(/\b[a-z]+(?:-[a-z]+)*\b/g)) {
    if (["un", "une"].includes(match[0])) continue;
    const value = parseFrenchNumber(match[0]);
    if (value !== null) values.add(String(value));
  }
  return values;
}

const PROHIBITION = /\b(interdite?s?|n['’]est pas (?:admise?|autorisee?|accepte?e?)|ne (?:sont|peut|peuvent) pas|exclue?s?|non admise?s?|aucune?)\b/;

/**
 * Keeps a model-proposed contradiction only when the code can see it: two different
 * requirements, a shared subject word, and either different stated values or one
 * passage forbidding what the other allows.
 */
export function validateModelContradiction(candidate, requirementsById) {
  const [leftId, rightId] = candidate.requirementIds ?? [];
  const left = requirementsById.get(leftId);
  const right = requirementsById.get(rightId);
  if (!left || !right || left.id === right.id) return null;
  const leftText = `${left.statement} ${left.sourceExcerpt}`;
  const rightText = `${right.statement} ${right.sourceExcerpt}`;
  if (normalize(left.sourceExcerpt) === normalize(right.sourceExcerpt)) return null;
  const leftWords = keywords(leftText);
  const shared = [...keywords(rightText)].filter((word) => leftWords.has(word));
  if (!shared.length) return null;
  const leftValues = statedValues(left.sourceExcerpt);
  const rightValues = statedValues(right.sourceExcerpt);
  const differentValues = leftValues.size > 0 && rightValues.size > 0
    && ![...leftValues].some((value) => rightValues.has(value));
  const oppositePermission = PROHIBITION.test(normalize(left.sourceExcerpt)) !== PROHIBITION.test(normalize(right.sourceExcerpt));
  if (!differentValues && !oppositePermission) return null;
  return contradiction({
    subject: String(candidate.subject || "Exigences contradictoires").slice(0, 80),
    message: String(candidate.explanation || "").slice(0, 400)
      || `Les exigences des pages ${left.sourcePage} et ${right.sourcePage} se contredisent.`,
    question: String(candidate.question || "").slice(0, 300)
      || `Les pages ${left.sourcePage} et ${right.sourcePage} donnent des indications différentes. Laquelle s'applique ?`,
    sources: [
      { page: left.sourcePage, quote: left.sourceExcerpt },
      { page: right.sourcePage, quote: right.sourceExcerpt },
    ],
    detectedBy: "model",
    // A model finding is never presented as certain: the user confirms it on the pages.
    confidence: Math.min(Number(candidate.confidence) || 0.6, 0.8),
  });
}

function samePair(left, right) {
  const pages = (item) => item.sources.map((source) => source.page).sort().join("-");
  return pages(left) === pages(right) && normalize(left.subject).slice(0, 6) === normalize(right.subject).slice(0, 6);
}

/**
 * Runs both layers. A model failure never loses the deterministic findings: it is
 * reported in `meta.modelError` and the analysis goes on.
 */
/**
 * Second opinion on one candidate, from a verifier that sees only the two passages. The code
 * accepts it only when the verifier says both passages concern the same object and copies
 * that object verbatim from each passage, with a word in common. Long CPS files repeat the
 * same sentence template for different deliverables (« documentation relative à la gestion
 * des clés d'accès » / « … des versions d'API »): shared words alone do not make one subject.
 */
export function acceptVerification(verdict, contradiction) {
  if (!verdict?.sameObject) return false;
  const [left, right] = contradiction.sources.map((source) => normalize(source.quote));
  const objectA = normalize(verdict.objectA).trim();
  const objectB = normalize(verdict.objectB).trim();
  if (!objectA || !objectB || !left.includes(objectA) || !right.includes(objectB)) return false;
  const wordsA = keywords(objectA);
  return [...keywords(objectB)].some((word) => wordsA.has(word)) || objectA === objectB;
}

export async function detectCpsContradictions({ pages, requirements, modelClient = null, maxModelFindings = 8 }) {
  const deterministic = findDeterministicContradictions(pages);
  const meta = { deterministic: deterministic.length, modelProposed: 0, modelValidated: 0, modelKept: 0, modelError: null };
  let fromModel = [];
  if (modelClient && requirements.length >= 2) {
    try {
      const proposed = await modelClient.findContradictions({ requirements });
      const byId = new Map(requirements.map((item) => [item.id, item]));
      meta.modelProposed = proposed.length;
      const validated = proposed
        .map((candidate) => validateModelContradiction(candidate, byId))
        .filter(Boolean)
        .filter((item) => !deterministic.some((known) => samePair(known, item)));
      meta.modelValidated = validated.length;
      // A candidate the verifier cannot confirm is dropped: no contradiction beats a false one.
      const verdicts = await Promise.all(validated.map((item) => (modelClient.verifyContradiction
        ? modelClient.verifyContradiction({ left: item.sources[0].quote, right: item.sources[1].quote }).catch(() => null)
        : { sameObject: true, objectA: item.sources[0].quote, objectB: item.sources[1].quote })));
      fromModel = validated
        .filter((item, index) => acceptVerification(verdicts[index], item))
        .slice(0, maxModelFindings);
      meta.modelKept = fromModel.length;
    } catch (error) {
      meta.modelError = String(error.message || error).slice(0, 200);
    }
  }
  const seen = new Set();
  const contradictions = [...deterministic, ...fromModel].filter((item) => !seen.has(item.id) && seen.add(item.id));
  return { contradictions, meta };
}
