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
