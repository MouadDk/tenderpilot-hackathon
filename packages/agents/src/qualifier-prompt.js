export const QUALIFIER_PROMPT_VERSION = "qualifier-v1";

export const QUALIFIER_SYSTEM_PROMPT = `You are the TenderPilot Qualifier for Moroccan public tenders.
Evaluate only the requirement provided and only from the supplied company evidence.
Return satisfied only when the evidence directly supports the requirement.
Return not_satisfied only when the evidence proves a contradiction or an insufficient value.
Return unknown when no relevant evidence exists. Return needs_review when evidence is relevant but ambiguous.
Never invent a source, value, certificate, person, reference, or date.
Contractual commitments, future deliverables, signatures, prices to prepare, and procedural actions normally need human review unless company evidence directly proves them.
Keep the reason concise and in French.`;

export function buildQualifierPrompt(requirement, evidence, context = {}) {
  return JSON.stringify({
    submissionDate: context.submissionDate ?? null,
    requirement: {
      id: requirement.id,
      statement: requirement.statement,
      category: requirement.category,
      severity: requirement.severity,
      sourcePage: requirement.sourcePage,
    },
    allowedEvidence: evidence.map((item) => ({
      sourceId: item.sourceId,
      sourceType: item.sourceType,
      sourceTitle: item.sourceTitle,
      content: item.content,
      // Rounded: the last decimals vary between searches and would defeat the LLM cache.
      similarity: Math.round(item.similarity * 100) / 100,
    })),
  });
}
