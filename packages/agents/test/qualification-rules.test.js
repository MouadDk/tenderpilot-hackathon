import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import {
  buildQualification,
  evaluateDeterministicRequirement,
  findSubmissionDate,
} from "../src/index.js";

const tenderId = randomUUID();
function requirement(overrides = {}) {
  return {
    id: randomUUID(),
    tenderId,
    statement: "Requirement",
    category: "administrative",
    severity: "eliminatory",
    sourcePage: 1,
    sourceExcerpt: "Requirement",
    confidence: 1,
    ...overrides,
  };
}

const company = {
  profile: {
    id: "COMPANY-01",
    legalName: "Atlas",
    employeeCount: 74,
    annualRevenueHtMad: { "2025": 15_000_000, "2024": 14_000_000, "2023": 13_000_000 },
    certifications: ["ISO 9001:2015"],
  },
  documents: [{
    id: "DOC-CNSS",
    title: "Attestation CNSS",
    type: "social_security_certificate",
    status: "available",
    expiresAt: "2026-04-24",
  }],
  references: [
    { id: "REF-1", title: "École A", sector: "éducation", description: "Portail", keywords: [], startYear: 2024, hasCompletionCertificate: true },
    { id: "REF-2", title: "École B", sector: "éducation", description: "ERP", keywords: [], startYear: 2023, hasCompletionCertificate: true },
  ],
  team: [],
};

test("submission deadline is read from the extracted schedule requirement", () => {
  const result = findSubmissionDate([requirement({ statement: "Les plis doivent parvenir au plus tard le 12/03/2026 à 09h30." })]);
  assert.equal(result, "2026-03-12");
});

test("revenue threshold is calculated from structured company figures", () => {
  const req = requirement({ statement: "Chiffre d'affaires annuel moyen supérieur à 12 778 000 MAD sur les trois derniers exercices.", category: "financial" });
  const result = evaluateDeterministicRequirement(req, company, { submissionDate: "2026-03-12" });
  assert.equal(result.status, "satisfied");
  assert.equal(result.matchedValue.averageAnnualRevenueHtMad, 14_000_000);
});

test("expired CNSS evidence becomes an eliminatory blocker", () => {
  const req = requirement({ statement: "Produire une attestation CNSS en cours de validité." });
  const evidence = evaluateDeterministicRequirement(req, company, { submissionDate: "2026-05-01" });
  assert.equal(evidence.status, "not_satisfied");
  const qualification = buildQualification(tenderId, [{ ...evidence, id: randomUUID() }], [req], "2026-05-01");
  assert.equal(qualification.decision, "no_go");
  assert.deepEqual(qualification.blockerRequirementIds, [req.id]);
});

test("reference count filters sector, recency, and completion certificates", () => {
  const req = requirement({
    statement: "Justifier d'au moins 3 références dans le secteur éducation au cours des cinq dernières années avec attestations de bonne exécution.",
    category: "reference",
  });
  const result = evaluateDeterministicRequirement(req, company, { submissionDate: "2026-03-12" });
  assert.equal(result.status, "not_satisfied");
  assert.equal(result.matchedValue.count, 2);
  assert.equal(result.matchedValue.minimum, 3);
});

test("a composite administrative dossier is not satisfied by one document", () => {
  const req = requirement({
    severity: "mandatory",
    statement: "Le dossier comprend la déclaration sur l'honneur, l'attestation fiscale, l'attestation CNSS et le registre de commerce.",
  });
  const result = evaluateDeterministicRequirement(req, company, { submissionDate: "2026-03-12" });
  assert.equal(result.status, "not_satisfied");
  assert.match(result.reason, /déclaration sur l'honneur/);
});

test("an absent named certification is a deterministic failure", () => {
  const req = requirement({ statement: "Être titulaire de la certification Qualiopi en cours de validité." });
  const result = evaluateDeterministicRequirement(req, company, { submissionDate: "2026-03-12" });
  assert.equal(result.status, "not_satisfied");
  assert.match(result.reason, /QUALIOPI/);
});
