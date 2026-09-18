import assert from "node:assert/strict";
import test from "node:test";
import { buildCompanyChunks, getSearchTerms, splitKnowledgeText, validateEmbedding } from "../src/index.js";

const profile = {
  id: "001987654000073",
  legalName: "ATLAS DIGITAL SERVICES SARL",
  legalForm: "SARL",
  identifiers: { ice: "001987654000073" },
  headquarters: "Casablanca",
  establishedYear: 2012,
  employeeCount: 60,
  annualRevenueHtMad: { 2025: 15_000_000 },
  certifications: ["ISO 9001:2015"],
  sectors: ["éducation"],
};

test("long knowledge text is split into bounded overlapping chunks", () => {
  const text = Array.from({ length: 180 }, (_, index) => `mot${index}`).join(" ");
  const chunks = splitKnowledgeText(text, { maxCharacters: 180, overlap: 30 });
  assert.ok(chunks.length > 1);
  assert.ok(chunks.every((chunk) => chunk.length <= 180));
  assert.ok(chunks.every((chunk) => chunk.length > 0));
});

test("company entities become attributable knowledge chunks", () => {
  const chunks = buildCompanyChunks({
    profile,
    documents: [{
      id: "DOC-CNSS",
      title: "Attestation CNSS",
      type: "social_security_certificate",
      status: "available",
      fileName: "cnss.pdf",
      issuedAt: "2026-01-24",
      expiresAt: "2026-04-24",
      extractedText: "Attestation valable trois mois.",
      metadata: {},
    }],
    references: [{
      id: "REF-001",
      client: "Ministère",
      sector: "éducation",
      title: "Plateforme scolaire",
      description: "Développement et maintenance.",
      amountHtMad: 2_000_000,
      startYear: 2024,
      durationMonths: 12,
      hasCompletionCertificate: true,
      keywords: ["éducation"],
    }],
    team: [{
      id: "TEAM-001",
      initials: "AB",
      role: "Chef de projet",
      yearsExperience: 10,
      degree: "Ingénieur",
      certifications: ["PMP"],
      languages: ["français"],
    }],
  });
  assert.deepEqual(new Set(chunks.map((chunk) => chunk.sourceType)), new Set([
    "profile", "document", "reference", "team_member",
  ]));
  const cnss = chunks.find((chunk) => chunk.sourceId === "DOC-CNSS");
  assert.ok(cnss.content.includes("2026-04-24"));
  assert.doesNotMatch(cnss.content, /Statut|available/);
  assert.equal(cnss.metadata.status, undefined);
  assert.ok(chunks.every((chunk) => /^[a-f0-9]{64}$/.test(chunk.contentHash)));
});

test("embedding validation enforces configured dimensions and finite numbers", () => {
  assert.equal(validateEmbedding([0.1, 0.2], 2).length, 2);
  assert.throws(() => validateEmbedding([0.1], 2), /exactly 2/);
  assert.throws(() => validateEmbedding([Number.NaN, 0.2], 2), /non-finite/);
});

test("hybrid retrieval terms retain business identifiers and remove filler words", () => {
  assert.deepEqual(
    getSearchTerms("Est-ce que l'entreprise possède la certification ISO 9001 ?"),
    ["certification", "iso", "9001"],
  );
});
