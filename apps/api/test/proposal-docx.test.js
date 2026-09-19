import assert from "node:assert/strict";
import test from "node:test";
import { buildApp } from "../src/app.js";
import { buildProposalExportModel, renderProposalDocx } from "../src/services/proposal-docx.js";

const sections = [
  {
    order: 1, title: "Équipe proposée", status: "needs_review",
    content: "Notre chef de projet C.Y. cumule 12 ans d'expérience.\n\n[À COMPLÉTER : 1 ingénieur de développement supplémentaire]",
    missingItems: ["1 ingénieur de développement supplémentaire"],
    evidenceSources: [{ kind: "team_member", id: "CV-01", label: "C.Y. — Chef de projet" }],
    warnings: [], requirementIds: ["req-1"],
  },
  {
    order: 0, title: "Compréhension du besoin", status: "approved",
    content: "Le marché porte sur l'audit du système d'information.",
    missingItems: [], evidenceSources: [], warnings: [], requirementIds: [],
  },
];

test("the export model keeps proposal text and hides internal identifiers", () => {
  const model = buildProposalExportModel({
    proposal: { title: "Mémoire technique — audit" },
    sections,
    companyName: "ATLAS DIGITAL SERVICES SARL",
    tenderLabel: "Appel d'offres AO-2026-004",
  });
  assert.deepEqual(model.sections.map((item) => item.heading), ["1. Compréhension du besoin", "2. Équipe proposée"]);
  assert.equal(model.sections[1].paragraphs.length, 2);
  assert.match(model.draftNotice, /1 section\(s\) non validée\(s\), 1 point\(s\) à compléter/);
  assert.deepEqual(model.appendix, [{ heading: "Équipe proposée", sources: ["C.Y. — Chef de projet"] }]);
  const serialized = JSON.stringify(model);
  assert.doesNotMatch(serialized, /CV-01|req-1|needs_review|confidence|similarity/);
});

test("only a validated proposal is exported without the draft notice", () => {
  const model = buildProposalExportModel({
    final: true,
    proposal: { title: "Mémoire" },
    sections: sections.map((item) => ({ ...item, status: "approved", missingItems: [] })),
    companyName: "Atlas",
    tenderLabel: "AO",
  });
  assert.equal(model.draftNotice, null);
});

test("the renderer produces a valid Word document", async () => {
  const buffer = await renderProposalDocx(buildProposalExportModel({
    proposal: { title: "Mémoire" }, sections, companyName: "Atlas", tenderLabel: "AO",
  }));
  assert.equal(buffer.subarray(0, 2).toString("ascii"), "PK");
  assert.ok(buffer.length > 3000);
});

test("GET export.docx downloads the proposal as a Word file", async (context) => {
  const app = buildApp({
    logger: false,
    proposalService: {
      async exportDocx() {
        return { buffer: Buffer.from("PK-docx"), fileName: "memoire-technique-AO-2026-004.docx" };
      },
    },
  });
  context.after(() => app.close());
  const response = await app.inject({ method: "GET", url: "/tenders/11111111-1111-4111-8111-111111111111/proposal/export.docx" });
  assert.equal(response.statusCode, 200);
  assert.match(response.headers["content-type"], /wordprocessingml/);
  assert.match(response.headers["content-disposition"], /memoire-technique-AO-2026-004\.docx/);
});

const qualification = {
  decision: "no_go",
  summary: "1 critère(s) d'éligibilité éliminatoire(s) non satisfait(s). L'opportunité est No-Go.",
  blockerRequirementIds: ["req-pm"],
  evidenceMatches: [
    {
      requirementId: "req-pm", status: "not_satisfied", requirementNature: "eligibility",
      reason: "Chef de projet : le CPS exige au moins 13 ans d'expérience, le meilleur CV (C.Y.) en a 12.",
    },
    {
      requirementId: "req-cnss", status: "not_satisfied", requirementNature: "submission_document",
      reason: "Dossier administratif : pièces à renouveler avant le dépôt — attestation-cnss expirée le 24/04/2026, à renouveler avant la date limite du 14/07/2026 : point de vigilance, pas un motif de No-Go. ; attestation-fiscale expirée le 18/08/2026, à renouveler avant la date limite du 14/07/2026 : point de vigilance, pas un motif de No-Go.",
    },
    {
      requirementId: "req-refs", status: "satisfied", requirementNature: "eligibility",
      reason: "4 référence(s) dans le secteur éducation.",
      matchedValue: { submissionActions: ["demander l'attestation de bonne exécution des références Agence Nationale des Ports et CNSS"] },
    },
  ],
};

test("the first page sums up the decision, blockers, gaps and actions before submission", () => {
  const model = buildProposalExportModel({
    proposal: { title: "Mémoire" },
    sections,
    qualification,
    requirements: [{ id: "req-pm", sourcePage: 5, statement: "Affecter un chef de projet…" }],
    companyName: "ATLAS",
    tenderLabel: "Appel d'offres AO-2026-007",
  });
  assert.equal(model.summary.decision, "NO-GO");
  assert.equal(model.summary.headline, "1 condition(s) éliminatoire(s) non remplie(s) : l'offre serait rejetée en l'état.");
  assert.equal(model.summary.isGo, false);
  assert.deepEqual(model.summary.blockers, ["Chef de projet : le CPS exige au moins 13 ans d'expérience, le meilleur CV (C.Y.) en a 12. (avis, page 5)"]);
  assert.deepEqual(model.summary.toComplete, ["1 ingénieur de développement supplémentaire"]);
  assert.deepEqual(model.summary.actions, [
    "Attestation-cnss expirée le 24/04/2026, à renouveler avant la date limite du 14/07/2026",
    "Attestation-fiscale expirée le 18/08/2026, à renouveler avant la date limite du 14/07/2026",
    "Demander l'attestation de bonne exécution des références Agence Nationale des Ports et CNSS",
  ]);
  assert.doesNotMatch(JSON.stringify(model.summary), /req-|REF-|CV-\d/);
});

test("without a qualification there is no summary, and the document still renders", async () => {
  const model = buildProposalExportModel({ proposal: { title: "Mémoire" }, sections, companyName: "ATLAS", tenderLabel: "AO" });
  assert.equal(model.summary, null);
  const withSummary = buildProposalExportModel({ proposal: { title: "Mémoire" }, sections, qualification, companyName: "ATLAS", tenderLabel: "AO" });
  const buffer = await renderProposalDocx(withSummary);
  assert.equal(buffer.subarray(0, 2).toString(), "PK");
});

test("the summary lists missing items without markers and the sworn statement once", () => {
  const summary = buildProposalExportModel({
    proposal: { title: "Mémoire" },
    sections: [{ ...sections[0], missingItems: ["[À COMPLÉTER : aucune référence dans le secteur santé]", "1 ingénieur de développement supplémentaire"] }],
    qualification: {
      decision: "go",
      summary: "Les critères sont satisfaits. 40 action(s) restent à traiter avant le dépôt.",
      blockerRequirementIds: [],
      evidenceMatches: [
        { requirementId: "a", status: "needs_review", requirementNature: "submission_document", reason: "La déclaration sur l'honneur doit être générée, datée et signée.", matchedValue: { submissionAction: "generate_sign_and_attach" } },
        { requirementId: "b", status: "needs_review", requirementNature: "submission_document", reason: "Dossier", matchedValue: { submissionActions: ["générer et signer la déclaration sur l'honneur"] } },
      ],
    },
    companyName: "ATLAS",
    tenderLabel: "AO",
  }).summary;
  assert.equal(summary.headline, "les conditions de participation vérifiables sont remplies.");
  assert.deepEqual(summary.toComplete, ["aucune référence dans le secteur santé", "1 ingénieur de développement supplémentaire"]);
  assert.deepEqual(summary.actions, ["Générer et signer la déclaration sur l'honneur"]);
});

test("an undated model explanation is never listed as an action before submission", () => {
  const summary = buildProposalExportModel({
    proposal: { title: "Mémoire" },
    sections,
    qualification: {
      decision: "go", summary: "", blockerRequirementIds: [],
      evidenceMatches: [{ requirementId: "x", status: "not_satisfied", requirementNature: "submission_document", reason: "Les preuves montrent des mémoires techniques mais pas de planning." }],
    },
    companyName: "ATLAS",
    tenderLabel: "AO",
  }).summary;
  assert.deepEqual(summary.actions, []);
});

test("after a validation, the draft points to the frozen final version", () => {
  const model = buildProposalExportModel({
    proposal: { title: "Mémoire" },
    sections,
    finalVersion: { version: 2, approvedAt: "2026-09-19T18:00:00.000Z" },
    companyName: "ATLAS",
    tenderLabel: "AO",
  });
  assert.match(model.draftNotice, /^Brouillon : état actuel du mémoire/);
  assert.match(model.draftNotice, /version finale n° 2, validée le 19\/09\/2026, est téléchargeable séparément/);
});

test("GET final.docx downloads the frozen version, and says so when there is none", async (context) => {
  const buffer = Buffer.from("PK final");
  const app = buildApp({
    logger: false,
    proposalService: {
      async finalDocx(id) {
        if (id === "11111111-1111-4111-8111-111111111111") return { buffer, fileName: "memoire-technique-AO-FINAL.docx" };
        throw Object.assign(new Error("Aucune version finale : validez d'abord le mémoire."), { statusCode: 404 });
      },
    },
  });
  context.after(() => app.close());
  const found = await app.inject({ method: "GET", url: "/tenders/11111111-1111-4111-8111-111111111111/proposal/final.docx" });
  assert.equal(found.statusCode, 200);
  assert.match(found.headers["content-disposition"], /memoire-technique-AO-FINAL\.docx/);
  const missing = await app.inject({ method: "GET", url: "/tenders/22222222-2222-4222-8222-222222222222/proposal/final.docx" });
  assert.equal(missing.statusCode, 404);
});
