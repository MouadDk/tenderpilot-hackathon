import assert from "node:assert/strict";
import test from "node:test";
import {
  EvidenceMatchSchema,
  EvidenceStatusSchema,
  QualificationSchema,
  RequirementSchema,
  TenderPageSchema,
} from "../src/index.js";

test("all explicit evidence states are accepted", () => {
  for (const state of ["satisfied", "not_satisfied", "unknown", "needs_review"]) {
    assert.equal(EvidenceStatusSchema.parse(state), state);
  }
});

test("requirements preserve a valid page citation and confidence", () => {
  const result = RequirementSchema.parse({
    id: "REQ-001",
    tenderId: "AO-2026-001",
    statement: "The bidder must hold ISO 9001:2015.",
    category: "administrative",
    severity: "eliminatory",
    sourcePage: 2,
    sourceExcerpt: "Être titulaire de la certification ISO 9001:2015",
    confidence: 0.98,
  });

  assert.equal(result.sourcePage, 2);
});

test("a satisfied evidence match requires a source", () => {
  const result = EvidenceMatchSchema.safeParse({
    id: "MATCH-001",
    requirementId: "REQ-001",
    status: "satisfied",
    sources: [],
    reason: "Certification found.",
    confidence: 0.9,
  });

  assert.equal(result.success, false);
});

test("a no_go qualification requires at least one blocker", () => {
  const result = QualificationSchema.safeParse({
    id: "QUAL-001",
    tenderId: "AO-2026-001",
    decision: "no_go",
    score: 25,
    summary: "The company does not meet an eliminatory requirement.",
    blockerRequirementIds: [],
    warnings: [],
    assumptions: [],
    evidenceMatches: [],
  });

  assert.equal(result.success, false);
});

test("a processed readable page cannot have empty text", () => {
  const result = TenderPageSchema.safeParse({
    id: "PAGE-001",
    tenderId: "AO-2026-001",
    pageNumber: 1,
    extractionMethod: "text",
    status: "processed",
    text: "",
    warnings: [],
    createdAt: "2026-09-17T12:00:00.000Z",
  });

  assert.equal(result.success, false);
});
