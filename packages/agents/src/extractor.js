import { randomUUID } from "node:crypto";
import { Annotation, END, START, StateGraph } from "@langchain/langgraph";
import { RequirementSchema } from "@tenderpilot/contracts";
import { createExtractorModelClient } from "./model-clients.js";
import { formatCitationFeedback, validateRequirementCitations } from "./citation-validator.js";
import { EXTRACTOR_PROMPT_VERSION } from "./extractor-prompt.js";

const ExtractorState = Annotation.Root({
  pages: Annotation(),
  attempt: Annotation({ reducer: (_left, right) => right, default: () => 1 }),
  feedback: Annotation({ reducer: (_left, right) => right, default: () => "" }),
  candidates: Annotation({ reducer: (_left, right) => right, default: () => [] }),
  accepted: Annotation({ reducer: (_left, right) => right, default: () => [] }),
  rejected: Annotation({ reducer: (_left, right) => right, default: () => [] }),
  rawResponses: Annotation({ reducer: (left, right) => left.concat(right), default: () => [] }),
  warnings: Annotation({ reducer: (left, right) => left.concat(right), default: () => [] }),
});

export function createExtractorGraph({ modelClient }) {
  const graph = new StateGraph(ExtractorState)
    .addNode("extract", async (state) => {
      const response = await modelClient.extract({ pages: state.pages, feedback: state.feedback });
      return {
        candidates: response.output.requirements,
        rawResponses: [{ ...response.output, model: response.model, usage: response.usage }],
        warnings: response.output.warnings,
      };
    })
    .addNode("validate_citations", async (state) => {
      const validation = validateRequirementCitations(state.candidates, state.pages);
      return { accepted: validation.accepted, rejected: validation.rejected };
    })
    .addNode("prepare_retry", async (state) => ({
      attempt: state.attempt + 1,
      feedback: formatCitationFeedback(state.rejected),
      warnings: [`Relecture automatique : ${state.rejected.length} citation(s) introuvable(s) sur la page indiquée, redemandée(s) au modèle.`],
    }))
    .addEdge(START, "extract")
    .addEdge("extract", "validate_citations")
    .addConditionalEdges(
      "validate_citations",
      (state) => (state.rejected.length > 0 && state.attempt < 2 ? "retry" : "done"),
      { retry: "prepare_retry", done: END },
    )
    .addEdge("prepare_retry", "extract");
  // Run inside an Orchestrator step: never inherit its checkpointer, or a resumed run
  // replays the previous call's state instead of processing the new input.
  return graph.compile({ checkpointer: false });
}

function chunkPages(pages, batchSize) {
  const batches = [];
  for (let index = 0; index < pages.length; index += batchSize) {
    batches.push(pages.slice(index, index + batchSize));
  }
  return batches;
}

function deduplicate(requirements) {
  const seen = new Set();
  return requirements.filter((requirement) => {
    const key = `${requirement.sourcePage}:${requirement.statement.toLocaleLowerCase("fr").replace(/\s+/g, " ").trim()}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export async function extractTenderRequirements({
  tenderId,
  pages,
  modelClient = createExtractorModelClient(),
  batchSize = 3,
}) {
  if (!pages.length) throw new Error("The tender has no extracted pages to analyze");
  const graph = createExtractorGraph({ modelClient });
  const allAccepted = [];
  const rawResponses = [];
  const warnings = [];
  let rejectedCount = 0;

  for (const batch of chunkPages(pages, batchSize)) {
    const result = await graph.invoke({ pages: batch });
    allAccepted.push(...result.accepted);
    rawResponses.push(...result.rawResponses);
    warnings.push(...result.warnings);
    if (result.rejected.length) {
      rejectedCount += result.rejected.length;
      warnings.push(
        ...result.rejected.map(({ requirement, reason }) =>
          `Rejected citation for page ${requirement.sourcePage}: ${reason}`,
        ),
      );
    }
  }

  const requirements = deduplicate(allAccepted).map((item) =>
    RequirementSchema.parse({
      ...item,
      id: randomUUID(),
      tenderId,
      reviewNote: item.reviewNote || undefined,
    }),
  );

  return {
    requirements,
    rawResponses,
    warnings: [...new Set(warnings)],
    rejectedCount,
    needsReview: rejectedCount > 0,
    promptVersion: EXTRACTOR_PROMPT_VERSION,
    model: modelClient.model,
  };
}
