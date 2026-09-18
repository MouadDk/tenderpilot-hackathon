import assert from "node:assert/strict";
import test from "node:test";
import { buildApp } from "../src/app.js";

const profile = { id: "001987654000073", legalName: "ATLAS DIGITAL SERVICES SARL" };
const documents = [{ id: "DOC-ATTESTATION-CNSS", expiresAt: "2026-04-24" }];
const references = [{ id: "REF-001" }];
const team = [{ id: "TEAM-001" }];

function createCompanyService() {
  return {
    async getProfile() { return profile; },
    async getDocuments() { return documents; },
    async getReferences() { return references; },
    async getTeam() { return team; },
    async getCompleteData() { return { profile, documents, references, team }; },
  };
}

test("GET /company returns the complete company source data", async (context) => {
  const app = buildApp({ logger: false, companyService: createCompanyService() });
  context.after(() => app.close());
  const response = await app.inject({ method: "GET", url: "/company" });
  assert.equal(response.statusCode, 200);
  assert.deepEqual(JSON.parse(response.payload), { profile, documents, references, team });
});

test("company collection endpoints expose each source group", async (context) => {
  const app = buildApp({ logger: false, companyService: createCompanyService() });
  context.after(() => app.close());

  const cases = [
    ["/company/profile", { profile }],
    ["/company/documents", { documents }],
    ["/company/references", { references }],
    ["/company/team", { team }],
  ];
  for (const [url, expected] of cases) {
    const response = await app.inject({ method: "GET", url });
    assert.equal(response.statusCode, 200);
    assert.deepEqual(JSON.parse(response.payload), expected);
  }
});
