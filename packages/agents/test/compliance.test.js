import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import {
  acceptModelFindings,
  companySourceTexts,
  createComplianceGraph,
  evaluateComplianceRules,
  openBlockingFindings,
  sentences,
} from "../src/index.js";

const tenderId = randomUUID();
const company = {
  profile: {
    id: "001987654000073", legalName: "ATLAS", legalForm: "SARL", establishedYear: 2014, employeeCount: 84,
    annualRevenueHtMad: { 2025: 61500000 }, certifications: ["ISO 9001:2015", "ISO 27001:2022", "Qualiopi"],
  },
  documents: [],
  references: [
    { id: "REF-03", client: "Office National des Aéroports", title: "Portail", amountHtMad: 6424000, startYear: 2023, durationMonths: 8 },
    { id: "REF-05", client: "Agence Nationale des Ports", title: "Audit", amountHtMad: 4511000, startYear: 2022, durationMonths: 12 },
  ],
  team: [
    { id: "CV-01", initials: "C.Y.", role: "Chef de projet", yearsExperience: 12, certifications: ["ITIL v4", "PMP"] },
    { id: "CV-03", initials: "X.L.", role: "Ingénieur de développement", yearsExperience: 12, certifications: [] },
  ],
};

function requirement(statement, overrides = {}) {
  return { id: randomUUID(), tenderId, statement, category: "technical", severity: "mandatory", sourcePage: 2, sourceExcerpt: statement, confidence: 1, ...overrides };
}

function section(sectionKey, content, overrides = {}) {
  return {
    id: randomUUID(), sectionKey, title: sectionKey, content, status: "generated", lastEditedBy: "agent",
    version: 1, requirementIds: [], evidenceSources: [], ...overrides,
  };
}

const allSections = (extra = {}) => ["understanding", "methodology", "quality", "team", "references", "planning", "means"]
  .map((key) => extra[key] ?? section(key, "Texte conforme."));

const codes = (findings) => findings.map((item) => item.code);

test("sentences never split after initials", () => {
  assert.deepEqual(sentences("X.L. apporte 14 ans. C.Y., chef de projet, 12 ans."), ["X.L. apporte 14 ans.", "C.Y., chef de projet, 12 ans."]);
});

test("company source texts never merge adjacent numbers", () => {
  const texts = companySourceTexts(company);
  assert.match(texts.get("REF-03"), /6424000 ; 2023 ; 8 mois/);
});

test("a certification the company does not hold is a blocker, even in a human edit", () => {
  const quality = section("quality", "Nous sommes certifiés ISO 45001 depuis plusieurs années.", { lastEditedBy: "human" });
  const findings = evaluateComplianceRules({ sections: allSections({ quality }), requirements: [], qualification: null, company });
  const certification = findings.find((item) => item.code === "CERTIFICATION_NOT_HELD");
  assert.equal(certification.severity, "blocker");
  assert.equal(certification.repairable, false);
  assert.equal(openBlockingFindings([{ ...certification, status: "open" }]).length, 1);
});

test("held certifications and requirement quotes are not flagged", () => {
  const quality = section("quality", "Nous sommes certifiés ISO 9001:2015 et ISO 27001. Le marché exige la certification ISO 45001.", {
    evidenceSources: [{ kind: "company_profile", id: "001987654000073", label: "ATLAS" }],
  });
  const team = section("team", "C.Y., chef de projet de 12 ans, est certifié PMP.", {
    evidenceSources: [{ kind: "team_member", id: "CV-01", label: "C.Y." }],
  });
  const iso45001 = requirement("Être titulaire de la certification ISO 45001:2018.", { category: "administrative" });
  const findings = evaluateComplianceRules({ sections: allSections({ quality, team }), requirements: [iso45001], qualification: null, company });
  assert.ok(!codes(findings).includes("CERTIFICATION_NOT_HELD"));
  assert.ok(!codes(findings).includes("UNSUPPORTED_NUMBER"));
});

test("a number attached to the wrong reference or CV is caught", () => {
  const references = section("references", "Pour l'Office National des Aéroports, nous avons réalisé en 2022 un portail de 4 511 000 MAD HT.", {
    evidenceSources: [{ kind: "reference_project", id: "REF-03", label: "Portail" }, { kind: "reference_project", id: "REF-05", label: "Audit" }],
  });
  const team = section("team", "X.L. apporte 14 ans d'expérience.", { evidenceSources: [{ kind: "team_member", id: "CV-03", label: "X.L." }] });
  const findings = evaluateComplianceRules({ sections: allSections({ references, team }), requirements: [], qualification: null, company });
  assert.equal(findings.filter((item) => item.code === "REFERENCE_FACT_MISMATCH").length, 2);
  assert.ok(codes(findings).includes("TEAM_FACT_MISMATCH"));
  assert.ok(findings.filter((item) => item.code === "REFERENCE_FACT_MISMATCH").every((item) => item.repairable));
});

test("an invented number is unsupported, a tender number is allowed", () => {
  const planning = section("planning", "Le délai global de 12 mois sera respecté avec 250 jours de recette.");
  const req = requirement("Le délai global d'exécution est fixé à 12 mois.", { category: "schedule" });
  const findings = evaluateComplianceRules({ sections: allSections({ planning }), requirements: [req], qualification: null, company });
  const unsupported = findings.filter((item) => item.code === "UNSUPPORTED_NUMBER");
  assert.deepEqual(unsupported.map((item) => item.fingerprint.split("|").pop()), ["250"]);
});

test("blockers, hidden team gaps, pending documents and unreadable pages are reported", () => {
  const blocker = requirement("Être titulaire de la certification ISO 45001:2018.", { category: "administrative", severity: "eliminatory" });
  const composition = requirement("La composition minimale est : 1 chef de projet (10 ans), 3 ingénieurs de développement (4 ans).", { category: "team" });
  const cnss = requirement("Produire une attestation CNSS en cours de validité.", { category: "administrative", severity: "eliminatory" });
  const team = section("team", "Notre équipe répond à l'ensemble des exigences du marché.");
  const qualification = {
    decision: "no_go",
    blockerRequirementIds: [blocker.id],
    evidenceMatches: [
      { requirementId: blocker.id, status: "not_satisfied", reason: "ISO 45001 absente.", requirementNature: "eligibility" },
      { requirementId: cnss.id, status: "not_satisfied", reason: "Expire avant la date limite.", requirementNature: "submission_document" },
    ],
  };
  const pages = [{ pageNumber: 3, extractionMethod: "unreadable", warnings: ["OCR_REQUIRED"] }];
  const findings = evaluateComplianceRules({ sections: allSections({ team }), requirements: [blocker, composition, cnss], qualification, company, pages });
  assert.equal(findings.find((item) => item.code === "ELIMINATORY_BLOCKER").severity, "blocker");
  assert.equal(findings.find((item) => item.code === "TEAM_SHORTFALL_HIDDEN").severity, "error");
  assert.equal(findings.find((item) => item.code === "SUBMISSION_ACTION").severity, "error");
  assert.ok(codes(findings).includes("UNREADABLE_PAGES"));
});

test("model findings must quote the section verbatim to be kept", () => {
  const target = section("planning", "Nous livrerons la plateforme en 18 mois dans la mesure du possible.");
  const reqId = randomUUID();
  const accepted = acceptModelFindings({
    findings: [
      { code: "CONTRADICTION_WITH_TENDER", requirementId: reqId, quote: "livrerons la plateforme en 18 mois", message: "Le marché impose 12 mois." },
      { code: "UNSUPPORTED_CLAIM", requirementId: null, quote: "phrase qui n'existe pas dans la section", message: "Invention." },
    ],
  }, target, new Set([reqId]));
  assert.equal(accepted.length, 1);
  assert.equal(accepted[0].severity, "error");
  assert.equal(accepted[0].requirementId, reqId);
  assert.equal(accepted[0].repairable, true);
});

test("the compliance loop repairs, reviews again, and stops after the round limit", async () => {
  const reviews = [];
  let repairs = 0;
  const graph = createComplianceGraph({
    maxRounds: 2,
    review: async () => {
      reviews.push(1);
      return [{ code: "UNSUPPORTED_NUMBER", severity: "error", repairable: true, proposalSectionId: "s1" }];
    },
    repair: async () => {
      repairs += 1;
      return { repaired: 1, notes: [] };
    },
  });
  const result = await graph.invoke({});
  assert.equal(repairs, 2);
  assert.equal(reviews.length, 3);
  assert.equal(result.round, 2);
  assert.equal(result.sectionsRepaired, 2);
});

test("human decisions survive a new review only when the text cannot prove them fixed", async () => {
  const { carryOverDecisions } = await import("../src/index.js");
  const previous = [
    { fingerprint: "SUBMISSION_ACTION|||cnss", status: "resolved", resolutionNote: "Renouvelée" },
    { fingerprint: "CERTIFICATION_NOT_HELD|quality||iso 45001", status: "resolved" },
    { fingerprint: "UNSUPPORTED_NUMBER|planning||250", status: "accepted_risk", resolutionNote: "Chiffre client" },
  ];
  const next = carryOverDecisions([
    { code: "SUBMISSION_ACTION", fingerprint: "SUBMISSION_ACTION|||cnss" },
    { code: "CERTIFICATION_NOT_HELD", fingerprint: "CERTIFICATION_NOT_HELD|quality||iso 45001" },
    { code: "UNSUPPORTED_NUMBER", fingerprint: "UNSUPPORTED_NUMBER|planning||250" },
  ], previous);
  assert.deepEqual(next.map((item) => item.status), ["resolved", "open", "accepted_risk"]);
});

test("a model finding asking to prove 'comparable projects' for a profile is dropped", () => {
  const team = section("team", "C.Y., chef de projet, justifiant de 12 années d'expérience en conduite de projets comparables, pilotera le projet.");
  const accepted = acceptModelFindings({
    findings: [
      { code: "UNSUPPORTED_CLAIM", requirementId: null, quote: "12 années d'expérience en conduite de projets comparables", message: "La preuve confirme 12 ans, mais pas l'expérience en projets comparables." },
      { code: "UNSUPPORTED_CLAIM", requirementId: null, quote: "C.Y., chef de projet, justifiant de 12 années", message: "Autre problème réel." },
    ],
  }, team, new Set());
  assert.equal(accepted.length, 1);
  assert.equal(accepted[0].message, "Autre problème réel.");
});

test("the sworn statement required alone and in the dossier list is one action", () => {
  const requirement = (statement) => ({ id: randomUUID(), statement, category: "administrative", severity: "mandatory", sourcePage: 2, sourceExcerpt: statement, confidence: 1 });
  const alone = requirement("Produire une déclaration sur l'honneur attestant que le concurrent n'est pas en liquidation.");
  const dossier = requirement("Le dossier administratif comprend la déclaration sur l'honneur et l'attestation fiscale.");
  const qualification = {
    decision: "go", blockerRequirementIds: [],
    evidenceMatches: [
      { requirementId: alone.id, status: "needs_review", requirementNature: "submission_document", reason: "La déclaration sur l'honneur doit être générée.", matchedValue: { submissionAction: "generate_sign_and_attach" } },
      { requirementId: dossier.id, status: "needs_review", requirementNature: "submission_document", reason: "Dossier", matchedValue: { submissionActions: ["générer et signer la déclaration sur l'honneur"] } },
    ],
  };
  const findings = evaluateComplianceRules({ sections: allSections(), requirements: [alone, dossier], qualification, company });
  const declarations = findings.filter((item) => item.code === "SUBMISSION_ACTION" && /déclaration sur l.honneur/i.test(item.message));
  assert.equal(declarations.length, 1);
});

test("model findings about attestations or reference counts in the references section are left to the rules", () => {
  const references = section("references", "Nous disposons de quatre références attestées dans le secteur énergie, réalisées récemment.");
  const accepted = acceptModelFindings({
    findings: [{ code: "CONTRADICTION_WITH_TENDER", requirementId: null, quote: "quatre références attestées dans le secteur énergie", message: "L'exigence demande 6 références attestées." }],
  }, references, new Set());
  assert.equal(accepted.length, 0);
});
