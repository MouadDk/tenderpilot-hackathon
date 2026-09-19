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

/**
 * Builds the exported content as plain data: professional proposal text only, with no
 * database identifiers, scores, or validator internals. Kept separate from rendering
 * so it can be tested without opening a .docx file.
 */
export function buildProposalExportModel({ proposal, sections, companyName, tenderLabel, final = false, openBlocking = 0, generatedAt = new Date() }) {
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
      : `Document de travail : ${unapproved} section(s) non validée(s), ${toComplete} point(s) à compléter, ${openBlocking} point(s) de conformité bloquant(s). Le mémoire n'a pas encore été validé.`,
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
      spacing: { after: 400 },
      children: [new TextRun({ text: `${model.tenderLabel} — ${model.date}`, color: "555555" })],
    }),
  ];
  if (model.draftNotice) {
    children.push(new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after: 400 },
      children: [new TextRun({ text: model.draftNotice, italics: true, color: "B45309" })],
    }));
  }
  for (const section of model.sections) {
    children.push(new Paragraph({ text: section.heading, heading: HeadingLevel.HEADING_1, spacing: { before: 360, after: 160 } }));
    for (const paragraph of section.paragraphs) {
      children.push(new Paragraph({ children: textRuns(paragraph), spacing: { after: 160 }, alignment: AlignmentType.JUSTIFIED }));
    }
  }
  if (model.appendix.length) {
    children.push(new Paragraph({ text: "Annexe — Éléments de preuve cités", heading: HeadingLevel.HEADING_1, pageBreakBefore: true }));
    for (const entry of model.appendix) {
      children.push(new Paragraph({ text: entry.heading, heading: HeadingLevel.HEADING_2, spacing: { before: 200 } }));
      for (const source of entry.sources) children.push(new Paragraph({ text: source, bullet: { level: 0 } }));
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
