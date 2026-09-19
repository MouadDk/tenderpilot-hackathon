import {
  AlignmentType,
  Document,
  Footer,
  HeadingLevel,
  Packer,
  PageNumber,
  Paragraph,
  TextRun,
} from "docx";

const PLACEHOLDER = /(\[À COMPLÉTER[^\]]*\])/i;
const SUMMARY_LIMIT = 8;
const DECISION_LABELS = { go: "GO", no_go: "NO-GO", needs_review: "À REVOIR" };
// Only the dated document checks become actions; other explanations stay in the analysis screen.
const DATED_LINE = /(expirée|délivrée) le \d{2}\/\d{2}\/\d{4}/;

function shorten(text, max) {
  const clean = String(text ?? "").replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max - 1).trimEnd()}…` : clean;
}

function unique(items) {
  return [...new Set(items.map((item) => item.trim()).filter(Boolean))];
}

function limited(items) {
  return items.length > SUMMARY_LIMIT
    ? [...items.slice(0, SUMMARY_LIMIT), `… et ${items.length - SUMMARY_LIMIT} autre(s) point(s) dans les sections.`]
    : items;
}

/** Dated renewal lines, without the explanation meant for the analysis screen. */
function vigilanceLines(reason) {
  const body = reason.includes(" — ") ? reason.split(" — ").slice(1).join(" — ") : reason;
  return body
    .split(" ; ")
    .map((line) => line.replace(/\s*[:(]\s*(?:point de vigilance|pas un motif)[^;]*$/i, "").replace(/\.$/, "").trim());
}

/** "[À COMPLÉTER : x]" → "x": the summary lists what is missing, not the marker. */
function missingItemText(item) {
  return item.replace(/^\s*\[?\s*À COMPLÉTER\s*:\s*/i, "").replace(/\]\s*$/, "").trim();
}

/** The decision in one sentence for the reader: no internal counters. */
function headlineOf(qualification, blockerCount) {
  if (qualification.decision === "go") return "les conditions de participation vérifiables sont remplies.";
  if (qualification.decision === "no_go") return `${blockerCount} condition(s) éliminatoire(s) non remplie(s) : l'offre serait rejetée en l'état.`;
  return "des conditions de participation restent à vérifier par l'équipe.";
}

function capitalize(text) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * The first-page summary: what the reader must know in ten seconds. Every line comes
 * from the Qualifier or the sections; nothing is written here that the analysis did not find.
 */
export function buildProposalSummary({ qualification, requirements = [], sections = [], contradictions = [] }) {
  if (!qualification) return null;
  const requirementsById = new Map(requirements.map((item) => [item.id, item]));
  const matchesById = new Map(qualification.evidenceMatches.map((item) => [item.requirementId, item]));
  const blockers = qualification.blockerRequirementIds.map((id) => {
    const requirement = requirementsById.get(id);
    const reason = matchesById.get(id)?.reason ?? requirement?.statement;
    if (!reason) return null;
    return `${shorten(reason, 240)}${requirement ? ` (avis, page ${requirement.sourcePage})` : ""}`;
  }).filter(Boolean);
  const toComplete = unique(sections.flatMap((section) => (section.missingItems ?? []).map(missingItemText)));
  const listedActions = qualification.evidenceMatches.flatMap((match) => [
    ...(match.matchedValue?.submissionActions ?? []),
    ...(match.requirementNature === "submission_document" && match.status === "not_satisfied" ? vigilanceLines(match.reason) : []),
  ].filter((line) => match.matchedValue?.submissionActions?.includes(line) || DATED_LINE.test(line)));
  // The sworn statement is often required twice (alone and in the dossier list): one action.
  const declaration = listedActions.some((line) => /déclaration sur l.honneur/i.test(line))
    ? []
    : qualification.evidenceMatches.filter((match) => match.matchedValue?.submissionAction).map((match) => match.reason);
  const actions = unique([...listedActions, ...declaration].map((line) => shorten(capitalize(line), 200)));
  return {
    decision: DECISION_LABELS[qualification.decision] ?? qualification.decision,
    isGo: qualification.decision === "go",
    headline: headlineOf(qualification, blockers.length),
    blockers,
    toComplete: limited(toComplete),
    toCompleteCount: toComplete.length,
    actions: limited(actions),
    // Contradictions inside the tender file: questions to send to the buyer before the deadline.
    questions: limited((contradictions ?? []).map((item) => (/\bpages?\b/i.test(item.question)
      ? item.question
      : `${item.question} (pages ${item.sources.map((source) => source.page).join(" et ")})`))),
  };
}

/**
 * Builds the exported content as plain data: professional proposal text only, with no
 * database identifiers, scores, or validator internals. Kept separate from rendering
 * so it can be tested without opening a .docx file.
 */
export function buildProposalExportModel({
  proposal,
  sections,
  companyName,
  tenderLabel,
  final = false,
  openBlocking = 0,
  generatedAt = new Date(),
  qualification = null,
  requirements = [],
  finalVersion = null,
  contradictions = [],
}) {
  const ordered = [...sections].sort((left, right) => left.order - right.order);
  const unapproved = ordered.filter((section) => section.status !== "approved").length;
  const toComplete = ordered.reduce((total, section) => total + section.missingItems.length, 0);
  return {
    title: proposal.title,
    companyName,
    tenderLabel,
    date: generatedAt.toLocaleDateString("fr-FR", { day: "2-digit", month: "long", year: "numeric" }),
    draftNotice: final
      ? null
      : finalVersion
        ? `Brouillon : état actuel du mémoire (${unapproved} section(s) non validée(s), ${toComplete} point(s) à compléter). La version finale n° ${finalVersion.version}, validée le ${new Date(finalVersion.approvedAt).toLocaleDateString("fr-FR")}, est téléchargeable séparément.`
        : `Document de travail : ${unapproved} section(s) non validée(s), ${toComplete} point(s) à compléter, ${openBlocking} point(s) de conformité bloquant(s). Le mémoire n'a pas encore été validé.`,
    summary: buildProposalSummary({ qualification, requirements, sections: ordered, contradictions }),
    sections: ordered.map((section, index) => ({
      heading: `${index + 1}. ${section.title}`,
      paragraphs: section.content.split(/\n{2,}/).map((paragraph) => paragraph.trim()).filter(Boolean),
    })),
    appendix: ordered
      .map((section) => ({
        heading: section.title,
        sources: [...new Set(section.evidenceSources.map((source) => source.label.split(/\s+Objet\s*:/i)[0].trim()))],
      }))
      .filter((entry) => entry.sources.length),
  };
}

function textRuns(paragraph) {
  return paragraph.split(PLACEHOLDER).filter(Boolean).map((part) => (PLACEHOLDER.test(part)
    ? new TextRun({ text: part, bold: true, highlight: "yellow" })
    : new TextRun({ text: part })));
}

function summaryList(title, items, { color, highlight } = {}) {
  if (!items.length) return [];
  return [
    new Paragraph({ spacing: { before: 140, after: 60 }, children: [new TextRun({ text: title, bold: true, color })] }),
    ...items.map((item) => new Paragraph({
      bullet: { level: 0 },
      spacing: { after: 40 },
      children: [new TextRun({ text: item, size: 20, highlight })],
    })),
  ];
}

function summaryParagraphs(summary) {
  return [
    new Paragraph({ text: "Synthèse de l'analyse", heading: HeadingLevel.HEADING_1, spacing: { before: 120, after: 120 } }),
    new Paragraph({
      spacing: { after: 80 },
      children: [
        new TextRun({ text: "Décision Go / No-Go : ", bold: true }),
        new TextRun({ text: summary.decision, bold: true, color: summary.isGo ? "15803D" : "B91C1C" }),
        new TextRun({ text: ` — ${summary.headline}` }),
      ],
    }),
    ...summaryList("Points bloquants", summary.blockers, { color: "B91C1C" }),
    ...summaryList(`À compléter par l'équipe (${summary.toCompleteCount})`, summary.toComplete, { color: "92400E", highlight: "yellow" }),
    ...summaryList("Actions avant le dépôt", summary.actions, { color: "1D4ED8" }),
    ...summaryList("Questions à poser au maître d'ouvrage (contradictions du dossier)", summary.questions ?? [], { color: "C2410C" }),
  ];
}

export async function renderProposalDocx(model) {
  const children = [
    new Paragraph({ text: model.title, heading: HeadingLevel.TITLE, alignment: AlignmentType.CENTER }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after: 120 },
      children: [new TextRun({ text: model.companyName, bold: true, size: 28 })],
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after: 240 },
      children: [new TextRun({ text: `${model.tenderLabel} — ${model.date}`, color: "555555" })],
    }),
  ];
  if (model.draftNotice) {
    children.push(new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after: 240 },
      children: [new TextRun({ text: model.draftNotice, italics: true, color: "B45309" })],
    }));
  }
  if (model.summary) children.push(...summaryParagraphs(model.summary));
  for (const section of model.sections) {
    children.push(new Paragraph({ text: section.heading, heading: HeadingLevel.HEADING_1, spacing: { before: 320, after: 140 } }));
    for (const paragraph of section.paragraphs) {
      children.push(new Paragraph({ children: textRuns(paragraph), spacing: { after: 140 }, alignment: AlignmentType.JUSTIFIED }));
    }
  }
  if (model.appendix.length) {
    // Compact: one line per section, so the sources stay visible without adding pages.
    children.push(new Paragraph({ text: "Annexe — Sources citées", heading: HeadingLevel.HEADING_1, spacing: { before: 320, after: 120 } }));
    for (const entry of model.appendix) {
      children.push(new Paragraph({
        spacing: { after: 80 },
        children: [
          new TextRun({ text: `${entry.heading} : `, bold: true, size: 18 }),
          new TextRun({ text: entry.sources.join(" ; "), size: 18, color: "444444" }),
        ],
      }));
    }
  }

  const document = new Document({
    creator: model.companyName,
    title: model.title,
    styles: { default: { document: { run: { font: "Calibri", size: 22 } } } },
    sections: [{
      properties: {},
      footers: {
        default: new Footer({
          children: [new Paragraph({
            alignment: AlignmentType.CENTER,
            children: [
              new TextRun({ text: `${model.companyName} — Mémoire technique — page `, size: 16, color: "777777" }),
              new TextRun({ children: [PageNumber.CURRENT], size: 16, color: "777777" }),
            ],
          })],
        }),
      },
      children,
    }],
  });
  return Packer.toBuffer(document);
}
