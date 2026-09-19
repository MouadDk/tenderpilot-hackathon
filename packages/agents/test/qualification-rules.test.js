import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import {
  buildQualification,
  classifyRequirementNature,
  evaluateDeterministicRequirement,
  findSubmissionDate,
  requirementNatureFor,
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

test("an expired CNSS attestation is a renewal action, not an eligibility blocker", () => {
  const req = requirement({ statement: "Produire une attestation CNSS en cours de validité." });
  const evidence = evaluateDeterministicRequirement(req, company, { submissionDate: "2026-05-01" });
  assert.equal(evidence.status, "not_satisfied");
  assert.match(evidence.reason, /renouveler/);
  const requirementNature = classifyRequirementNature(req);
  assert.equal(requirementNature, "submission_document");
  assert.equal(classifyRequirementNature(requirement({
    statement: "Le titulaire justifie d'une police d'assurance couvrant sa responsabilité civile professionnelle.",
    category: "contractual",
  })), "submission_document");
  const qualification = buildQualification(tenderId, [{
    ...evidence,
    id: randomUUID(),
    requirementNature,
    actionRequired: true,
  }], [req], "2026-05-01");
  assert.equal(qualification.decision, "go");
  assert.deepEqual(qualification.blockerRequirementIds, []);
  assert.equal(qualification.actionItems.length, 1);
});

test("a missing certification is an eligibility blocker even when the Extractor filed it as technical", () => {
  const req = requirement({
    statement: "Être titulaire de la certification ISO 22301:2019 et en justifier par la production du certificat en cours de validité.",
    category: "technical",
    severity: "mandatory",
  });
  const evidence = evaluateDeterministicRequirement(req, company, { submissionDate: "2026-03-12" });
  assert.equal(evidence.status, "not_satisfied");
  const requirementNature = classifyRequirementNature(req);
  assert.equal(requirementNature, "eligibility");
  const qualification = buildQualification(tenderId, [{
    ...evidence, id: randomUUID(), requirementNature, actionRequired: false,
  }], [req], "2026-03-12");
  assert.equal(qualification.decision, "no_go");
  assert.deepEqual(qualification.blockerRequirementIds, [req.id]);
});

test("a certification declared in the company profile is held, with an attach action", () => {
  const req = requirement({ statement: "Être titulaire de la certification ISO 9001:2015 et en justifier par la production du certificat en cours de validité." });
  const evidence = evaluateDeterministicRequirement(req, company, { submissionDate: "2026-03-12" });
  assert.equal(evidence.status, "satisfied");
  assert.equal(evidence.sources[0].field, "certifications");
  assert.equal(evidence.matchedValue.submissionActions.length, 1);
});

test("a reference without completion certificate counts in the sector, with a vigilance action", () => {
  const req = requirement({
    statement: "Justifier d'au moins 2 références de prestations similaires dans le secteur éducation, exécutées au cours des cinq dernières années et appuyées par des attestations de bonne exécution.",
    category: "reference",
  });
  const withUncertified = {
    ...company,
    references: [
      ...company.references,
      { id: "REF-3", title: "École C", sector: "éducation", description: "", keywords: [], startYear: 2024, hasCompletionCertificate: false },
      { id: "REF-4", title: "Ministère de l'Éducation", sector: "énergie", description: "", keywords: [], startYear: 2024, hasCompletionCertificate: true },
    ],
  };
  const result = evaluateDeterministicRequirement(req, withUncertified, { submissionDate: "2026-03-12" });
  assert.equal(result.status, "satisfied");
  assert.equal(result.matchedValue.count, 3);
  assert.deepEqual(result.sources.map((item) => item.id), ["REF-1", "REF-2", "REF-3"]);
  assert.deepEqual(result.matchedValue.withoutCertificate, ["REF-3"]);
  assert.equal(result.matchedValue.submissionActions.length, 1);
  assert.ok(result.reason.includes("(REF-3), à demander aux clients"));
});

test("a participation condition stays eliminatory when the Extractor marked it mandatory", () => {
  const req = requirement({
    statement: "Justifier d'au moins 3 références de prestations similaires dans le secteur éducation.",
    category: "reference",
    severity: "mandatory",
  });
  const evidence = evaluateDeterministicRequirement(req, company, { submissionDate: "2026-03-12" });
  const qualification = buildQualification(tenderId, [{
    ...evidence, id: randomUUID(), requirementNature: classifyRequirementNature(req), actionRequired: false,
  }], [req], "2026-03-12");
  assert.equal(qualification.decision, "no_go");
});

function qualifyOne(req, companyData) {
  const evidence = evaluateDeterministicRequirement(req, companyData, { submissionDate: "2026-03-12" });
  const qualification = buildQualification(tenderId, [{
    ...evidence, id: randomUUID(), requirementNature: requirementNatureFor(req, evidence), actionRequired: true,
  }], [req], "2026-03-12");
  return { evidence, qualification };
}

const managerTeam = (years) => ({ ...company, team: [{ id: "CV-01", initials: "C.Y.", role: "Chef de projet", yearsExperience: years }] });

test("a project manager below the CPS minimum is a blocker: No-Go (12 years for 13 required)", () => {
  const req = requirement({
    statement: "Affecter un chef de projet justifiant d'au moins 13 années d'expérience en conduite de projets comparables.",
    category: "team",
    severity: "mandatory",
  });
  const { evidence, qualification } = qualifyOne(req, managerTeam(12));
  assert.equal(evidence.status, "not_satisfied");
  assert.ok(evidence.reason.includes("exige au moins 13 ans"));
  assert.ok(evidence.reason.includes("(C.Y.) en a 12. Écart de 1 an :"));
  assert.match(evidence.reason, /autre profil/);
  assert.equal(qualification.decision, "no_go");
  assert.deepEqual(qualification.blockerRequirementIds, [req.id]);
});

test("a project manager gap inside a team composition is also a blocker", () => {
  const req = requirement({
    statement: "Le titulaire doit mobiliser une équipe composée au minimum de : 1 chef de projet (13 ans d'expérience), 1 architecte technique (6 ans).",
    category: "team",
    severity: "mandatory",
  });
  const { qualification } = qualifyOne(req, managerTeam(12));
  assert.equal(qualification.decision, "no_go");
});

test("a project manager meeting the minimum is not a blocker", () => {
  const req = requirement({
    statement: "Affecter un chef de projet justifiant d'au moins 12 années d'expérience en conduite de projets comparables.",
    category: "team",
    severity: "eliminatory",
  });
  const { evidence, qualification } = qualifyOne(req, managerTeam(12));
  assert.equal(evidence.status, "satisfied");
  assert.equal(qualification.decision, "go");
});

test("a short architect profile stays a staffing risk, not a blocker", () => {
  const req = requirement({
    statement: "Le titulaire doit mobiliser une équipe composée au minimum de : 1 chef de projet (10 ans d'expérience), 1 architecte technique (9 ans).",
    category: "team",
    severity: "mandatory",
  });
  const { evidence, qualification } = qualifyOne(req, {
    ...company,
    team: [
      { id: "CV-01", initials: "C.Y.", role: "Chef de projet", yearsExperience: 12 },
      { id: "CV-02", initials: "E.Q.", role: "Architecte technique", yearsExperience: 8 },
    ],
  });
  assert.equal(evidence.status, "not_satisfied");
  assert.equal(qualification.decision, "go");
});

test("the technical score threshold is reported as a risk with its parsed values", () => {
  const req = requirement({
    statement: "Une note technique inférieure à soixante points sur les quatre-vingt-cinq points techniques est éliminatoire.",
    category: "technical",
  });
  const evidence = evaluateDeterministicRequirement(req, company, {});
  assert.equal(evidence.status, "needs_review");
  assert.equal(evidence.matchedValue.minimumTechnicalScore, 60);
  assert.equal(evidence.matchedValue.maximumTechnicalScore, 85);
  assert.equal(classifyRequirementNature(req), "scored_technical");
});

test("too few references in the sector is a blocker", () => {
  const req = requirement({
    statement: "Justifier d'au moins 3 références dans le secteur éducation au cours des cinq dernières années avec attestations de bonne exécution.",
    category: "reference",
  });
  const result = evaluateDeterministicRequirement(req, company, { submissionDate: "2026-03-12" });
  assert.equal(result.status, "not_satisfied");
  assert.equal(result.matchedValue.count, 2);
  assert.equal(result.matchedValue.minimum, 3);
});

test("a sworn statement is a submission action instead of a false blocker", () => {
  const req = requirement({ statement: "Produire une déclaration sur l'honneur attestant que le concurrent n'est pas en liquidation." });
  const result = evaluateDeterministicRequirement(req, company, { submissionDate: "2026-03-12" });
  assert.equal(result.status, "needs_review");
  assert.equal(result.matchedValue.submissionAction, "generate_sign_and_attach");
});

test("a composite administrative dossier validates every document date", () => {
  const req = requirement({
    severity: "mandatory",
    statement: "Le dossier comprend la déclaration sur l'honneur, l'attestation fiscale, l'attestation CNSS et le registre de commerce.",
  });
  const completeCompany = {
    ...company,
    documents: [
      ...company.documents,
      { id: "DOC-TAX", title: "Attestation fiscale", type: "tax_certificate", status: "available", issuedAt: "2026-05-18", expiresAt: "2026-08-18" },
      { id: "DOC-RC", title: "Registre de commerce", type: "commercial_register", status: "available", issuedAt: "2026-01-10", expiresAt: "2026-06-10" },
    ],
  };
  const result = evaluateDeterministicRequirement(req, completeCompany, { submissionDate: "2026-03-12" });
  assert.equal(result.status, "not_satisfied");
  assert.match(result.reason, /après la date limite/);
});

test("a valid composite dossier passes eligibility while keeping the declaration as a submission action", () => {
  const req = requirement({
    severity: "eliminatory",
    statement: "Le dossier administratif comprend la déclaration sur l'honneur, l'attestation fiscale, l'attestation CNSS et le registre de commerce.",
  });
  const completeCompany = {
    ...company,
    documents: [
      ...company.documents,
      { id: "DOC-TAX", title: "Attestation fiscale", type: "tax_certificate", status: "available", issuedAt: "2026-01-05", expiresAt: "2026-08-18" },
      { id: "DOC-RC", title: "Registre de commerce", type: "commercial_register", status: "available", issuedAt: "2025-01-10" },
    ],
  };
  const result = evaluateDeterministicRequirement(req, completeCompany, { submissionDate: "2026-03-12" });
  assert.equal(classifyRequirementNature(req), "submission_document");
  assert.equal(result.status, "satisfied");
  assert.deepEqual(result.matchedValue.submissionActions, ["générer et signer la déclaration sur l'honneur"]);
});

test("a certificate issued after the tender deadline is not satisfied", () => {
  const req = requirement({ statement: "Produire une attestation fiscale délivrée depuis moins de trois mois." });
  const futureDocumentCompany = {
    ...company,
    documents: [{
      id: "DOC-TAX", title: "Attestation fiscale", type: "tax_certificate", status: "available",
      issuedAt: "2026-05-18", expiresAt: "2026-08-18",
    }],
  };
  const result = evaluateDeterministicRequirement(req, futureDocumentCompany, { submissionDate: "2026-01-09" });
  assert.equal(result.status, "not_satisfied");
  assert.match(result.reason, /après la date limite/);
});

test("a document now marked expired is accepted when it was valid on the tender deadline", () => {
  const req = requirement({ statement: "Produire une attestation CNSS en cours de validité." });
  const historicalCompany = {
    ...company,
    documents: [{
      id: "DOC-CNSS", title: "Attestation CNSS", type: "social_security_certificate", status: "expired",
      issuedAt: "2025-12-15", expiresAt: "2026-04-24",
    }],
  };
  const result = evaluateDeterministicRequirement(req, historicalCompany, { submissionDate: "2026-01-09" });
  assert.equal(result.status, "satisfied");
});

test("an absent named certification is a deterministic failure", () => {
  const req = requirement({ statement: "Être titulaire de la certification Qualiopi en cours de validité." });
  const result = evaluateDeterministicRequirement(req, company, { submissionDate: "2026-03-12" });
  assert.equal(result.status, "not_satisfied");
  assert.match(result.reason, /QUALIOPI/);
});

test("mandatory contract actions do not make an eligible opportunity impossible to Go", () => {
  const eligible = requirement({ statement: "Attestation CNSS valide", severity: "eliminatory" });
  const contract = requirement({ statement: "Respecter la confidentialité", category: "contractual", severity: "mandatory" });
  const qualification = buildQualification(tenderId, [
    {
      id: randomUUID(), requirementId: eligible.id, status: "satisfied", sources: [{ kind: "company_document", id: "DOC-CNSS", label: "CNSS" }],
      reason: "Valide", confidence: 1, requirementNature: "eligibility", actionRequired: false,
    },
    {
      id: randomUUID(), requirementId: contract.id, status: "needs_review", sources: [],
      reason: "À accepter", confidence: 1, requirementNature: "contract_commitment", actionRequired: true,
    },
  ], [eligible, contract], "2026-03-12");
  assert.equal(qualification.decision, "go");
  assert.equal(qualification.score, 100);
  assert.ok(qualification.readinessScore < 100);
  assert.equal(qualification.actionItems.length, 1);
});

test("a project-manager gap stated twice is reported as one blocker", () => {
  const clause = requirement({
    statement: "Affecter un chef de projet justifiant d'au moins 13 années d'expérience en conduite de projets comparables.",
    category: "team",
    severity: "mandatory",
  });
  const composition = requirement({
    statement: "Le titulaire doit mobiliser une équipe composée au minimum de : 1 chef de projet (13 ans d'expérience), 1 architecte technique (6 ans).",
    category: "team",
    severity: "mandatory",
  });
  const team = managerTeam(12);
  const matches = [clause, composition].map((req) => {
    const evidence = evaluateDeterministicRequirement(req, team, { submissionDate: "2026-03-12" });
    return { ...evidence, id: randomUUID(), requirementNature: requirementNatureFor(req, evidence), actionRequired: true };
  });
  const qualification = buildQualification(tenderId, matches, [clause, composition], "2026-03-12");
  assert.equal(qualification.decision, "no_go");
  assert.deepEqual(qualification.blockerRequirementIds, [clause.id]);
  // Same result when the composition comes first: the dedicated clause is the one reported.
  const reversed = buildQualification(tenderId, [...matches].reverse(), [composition, clause], "2026-03-12");
  assert.deepEqual(reversed.blockerRequirementIds, [clause.id]);
});

test("team gaps are explained as the organizers ask, as a risk", () => {
  const req = requirement({
    statement: "Le titulaire doit mobiliser une équipe composée au minimum de : 1 chef de projet (10 ans d'expérience), 1 architecte technique (9 ans), 5 ingénieurs de développement (4 ans).",
    category: "team",
    severity: "mandatory",
  });
  const staffed = {
    ...company,
    team: [
      { id: "CV-01", initials: "C.Y.", role: "Chef de projet", yearsExperience: 12 },
      { id: "CV-02", initials: "E.Q.", role: "Architecte technique", yearsExperience: 8 },
      ...[1, 2, 3].map((index) => ({ id: `CV-1${index}`, role: "Ingénieur de développement", yearsExperience: 6 })),
    ],
  };
  const { evidence, qualification } = qualifyOne(req, staffed);
  assert.ok(evidence.reason.includes("architecte technique : 8 ans pour 9 exigés"));
  assert.ok(evidence.reason.includes("ingénieurs de développement : 3 CV pour 5 demandé(s) (4 ans minimum)"));
  assert.ok(evidence.reason.includes("pas un motif de No-Go"));
  assert.equal(qualification.decision, "go");
});
