import assert from "node:assert/strict";
import test from "node:test";
import { extractTenderRequirements } from "../src/extractor.js";

const pages = [{
  pageNumber: 1,
  text: "Le candidat doit produire une attestation CNSS en cours de validité.",
}];

test("the extractor retries an invalid citation and keeps the corrected requirement", async () => {
  let calls = 0;
  const modelClient = {
    model: "gpt-4.1-test",
    async extract() {
      calls += 1;
      return {
        model: "gpt-4.1-test",
        usage: { prompt_tokens: 10, completion_tokens: 10 },
        output: {
          requirements: [{
            statement: "Produire une attestation CNSS valide",
            category: "administrative",
            severity: "mandatory",
            sourcePage: 1,
            sourceExcerpt: calls === 1
              ? "Une citation inventée qui ne figure pas sur la page."
              : "Le candidat doit produire une attestation CNSS en cours de validité.",
            confidence: 0.98,
            reviewNote: null,
          }],
          warnings: [],
        },
      };
    },
  };
  const result = await extractTenderRequirements({ tenderId: "tender-1", pages, modelClient });
  assert.equal(calls, 2);
  assert.equal(result.requirements.length, 1);
  assert.equal(result.requirements[0].sourcePage, 1);
  assert.equal(result.needsReview, false);
});

test("the extractor exposes unresolved citation failures for human review", async () => {
  const modelClient = {
    model: "gpt-4.1-test",
    async extract() {
      return {
        model: "gpt-4.1-test",
        usage: null,
        output: {
          requirements: [{
            statement: "Condition non vérifiable",
            category: "other",
            severity: "mandatory",
            sourcePage: 1,
            sourceExcerpt: "Ce texte ne se trouve jamais dans la page fournie.",
            confidence: 0.5,
            reviewNote: "Citation incertaine",
          }],
          warnings: [],
        },
      };
    },
  };
  const result = await extractTenderRequirements({ tenderId: "tender-1", pages, modelClient });
  assert.equal(result.requirements.length, 0);
  assert.equal(result.needsReview, true);
  assert.equal(result.rejectedCount, 1);
});
