import assert from "node:assert/strict";
import test from "node:test";
import { validateRequirementCitations } from "../src/citation-validator.js";

test("accepts a citation after normalizing whitespace and apostrophes", () => {
  const pages = [{ pageNumber: 2, text: "L’entreprise doit produire une attestation fiscale en cours de validité." }];
  const requirement = {
    statement: "Produire une attestation fiscale valide",
    category: "administrative",
    severity: "mandatory",
    sourcePage: 2,
    sourceExcerpt: "L'entreprise doit   produire une attestation fiscale en cours de validité.",
    confidence: 0.98,
    reviewNote: null,
  };
  const result = validateRequirementCitations([requirement], pages);
  assert.equal(result.accepted.length, 1);
  assert.equal(result.rejected.length, 0);
});

test("rejects an excerpt that is not present on the claimed page", () => {
  const pages = [{ pageNumber: 3, text: "Le délai d'exécution est de six mois." }];
  const requirement = {
    statement: "Présenter trois références",
    sourcePage: 3,
    sourceExcerpt: "Le candidat doit présenter trois références similaires.",
  };
  const result = validateRequirementCitations([requirement], pages);
  assert.equal(result.accepted.length, 0);
  assert.match(result.rejected[0].reason, /not found/i);
});

test("a table row quoted with its header is accepted only if every line is on the page", () => {
  const page = { pageNumber: 7, text: "PLANNING Jalon   Livrable   Échéance\nJ1   Acquisition des données   M+4\nJ2   Plateforme de supervision   M+7" };
  const cite = (sourceExcerpt) => validateRequirementCitations([{ statement: "Jalon", sourcePage: 7, sourceExcerpt }], [page]);
  assert.equal(cite("Jalon   Livrable   Échéance\nJ2   Plateforme de supervision   M+7").accepted.length, 1);
  assert.equal(cite("Jalon   Livrable   Échéance\nJ2   Plateforme de supervision   M+9").accepted.length, 0);
  assert.equal(cite("Jalon Livrable Échéance J2 Plateforme de supervision M+7").accepted.length, 0);
});
