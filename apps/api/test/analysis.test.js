import assert from "node:assert/strict";
import test from "node:test";
import { buildApp } from "../src/app.js";

const tenderId = "11111111-1111-4111-8111-111111111111";
const requirement = {
  id: "22222222-2222-4222-8222-222222222222",
  tenderId,
  statement: "Le chiffre d'affaires annuel doit dépasser 2 000 000 MAD.",
  category: "financial",
  severity: "mandatory",
  sourcePage: 3,
  sourceExcerpt: "Le chiffre d'affaires annuel doit dépasser 2 000 000 MAD",
  confidence: 0.96,
};

function createAnalysisService() {
  return {
    async analyze(id) {
      return { tenderId: id, jobId: `extract-requirements-${id}`, status: "queued", alreadyQueued: false };
    },
    async result(id) {
      return {
        tenderId: id,
        run: { id: "33333333-3333-4333-8333-333333333333", status: "completed" },
        requirements: [requirement],
      };
    },
    async correctPage({ tenderId: id, pageNumber, text }) {
      return {
        page: { id: requirement.id, tenderId: id, pageNumber, text },
        analysis: { tenderId: id, status: "queued" },
      };
    },
  };
}

test("POST /tenders/:id/analyze queues requirement extraction", async (context) => {
  const app = buildApp({ logger: false, analysisService: createAnalysisService() });
  context.after(() => app.close());
  const response = await app.inject({ method: "POST", url: `/tenders/${tenderId}/analyze` });
  assert.equal(response.statusCode, 202);
  assert.equal(JSON.parse(response.payload).status, "queued");
});

test("GET /tenders/:id/analysis returns the run and traceable requirements", async (context) => {
  const app = buildApp({ logger: false, analysisService: createAnalysisService() });
  context.after(() => app.close());
  const response = await app.inject({ method: "GET", url: `/tenders/${tenderId}/analysis` });
  assert.equal(response.statusCode, 200);
  const payload = JSON.parse(response.payload);
  assert.equal(payload.run.status, "completed");
  assert.deepEqual(payload.requirements, [requirement]);
});

test("analysis endpoints reject malformed tender IDs", async (context) => {
  const app = buildApp({ logger: false, analysisService: createAnalysisService() });
  context.after(() => app.close());
  const response = await app.inject({ method: "POST", url: "/tenders/not-a-uuid/analyze" });
  assert.equal(response.statusCode, 400);
});

test("PATCH page text saves a reviewed OCR correction and queues reanalysis", async (context) => {
  const app = buildApp({ logger: false, analysisService: createAnalysisService() });
  context.after(() => app.close());
  const response = await app.inject({
    method: "PATCH",
    url: `/tenders/${tenderId}/pages/2/text`,
    payload: { text: "Texte OCR corrigé après lecture du document.", reason: "Human review" },
  });
  assert.equal(response.statusCode, 202);
  const payload = JSON.parse(response.payload);
  assert.equal(payload.page.pageNumber, 2);
  assert.equal(payload.analysis.status, "queued");
});
