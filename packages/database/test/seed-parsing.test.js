import assert from "node:assert/strict";
import test from "node:test";
import { parseDocumentDates, parseDurationMonths } from "../src/seed.js";
import { formatDateOnly } from "../src/repositories/company.js";

test("parses a French validity period", () => {
  assert.equal(parseDurationMonths("Attestation valable trois mois."), 3);
});

test("derives the CNSS expiry from the issue date and validity period", () => {
  assert.deepEqual(
    parseDocumentDates("Délivrée à Casablanca le 24/01/2026, valable trois mois."),
    { issuedAt: "2026-01-24", expiresAt: "2026-04-24" },
  );
});

test("prefers an explicit expiry date", () => {
  assert.deepEqual(
    parseDocumentDates("Établie le 02/02/2026. Valable jusqu’au 17/05/2026."),
    { issuedAt: "2026-02-02", expiresAt: "2026-05-17" },
  );
});

test("serializes a PostgreSQL date without a timezone shift", () => {
  assert.equal(formatDateOnly(new Date(2026, 3, 24)), "2026-04-24");
});
