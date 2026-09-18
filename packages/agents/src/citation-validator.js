function normalizeCitationText(value) {
  return String(value || "")
    .normalize("NFKC")
    .replace(/[’‘`]/g, "'")
    .replace(/[–—]/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .toLocaleLowerCase("fr");
}

export function validateRequirementCitations(requirements, pages) {
  const pagesByNumber = new Map(pages.map((page) => [page.pageNumber, page]));
  const accepted = [];
  const rejected = [];

  for (const requirement of requirements) {
    const page = pagesByNumber.get(requirement.sourcePage);
    let reason;
    if (!page) {
      reason = `Page ${requirement.sourcePage} is not part of this extraction batch`;
    } else if (normalizeCitationText(requirement.sourceExcerpt).length < 12) {
      reason = "The source excerpt is too short to be a trustworthy citation";
    } else if (!normalizeCitationText(page.text).includes(normalizeCitationText(requirement.sourceExcerpt))) {
      reason = `The excerpt was not found on page ${requirement.sourcePage}`;
    }

    if (reason) rejected.push({ requirement, reason });
    else accepted.push(requirement);
  }

  return { accepted, rejected };
}

export function formatCitationFeedback(rejected) {
  return rejected
    .map(({ requirement, reason }, index) =>
      `${index + 1}. ${reason}. Statement: ${requirement.statement}. Re-copy an exact contiguous excerpt from the claimed page.`,
    )
    .join("\n");
}
