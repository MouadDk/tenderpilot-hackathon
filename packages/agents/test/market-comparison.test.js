import assert from "node:assert/strict";
import test from "node:test";
import { compareWithPastContracts, pastProposalName, readTenderFigures } from "../src/market-comparison.js";

const pages = [
  { pageNumber: 1, text: "APPEL D'OFFRES N° AO-2026-003 Objet : la mise en œuvre d'une plateforme d'échange et d'interopérabilité. Maître d'ouvrage   Office National des Aéroports\nLieu d'exécution   Salé\nEstimation du marché   6 195 000.00 MAD TTC\nDélai d'exécution   10 mois" },
  { pageNumber: 2, text: "La présente consultation a pour objet la mise en œuvre d'une plateforme d'échange et d'interopérabilité, conformément aux prescriptions. 4. 6.   Justifier d'au moins 2 références de prestations similaires dans le secteur transport, exécutées au cours des cinq dernières années." },
  { pageNumber: 7, text: "Total HT   5 162 500.20\nTVA 20%   1 032 500.04\nTotal TTC   6 195 000.24" },
];

const references = [
  { id: "REF-03", client: "Office National des Aéroports", sector: "transport", title: "La refonte du portail citoyen", amountHtMad: 6_424_000, startYear: 2023, durationMonths: 8, hasCompletionCertificate: true },
  { id: "REF-09", client: "Société Nationale des Autoroutes", sector: "transport", title: "La mise en place d'un bus d'interopérabilité", amountHtMad: 4_500_000, startYear: 2024, durationMonths: 12, hasCompletionCertificate: true },
  { id: "REF-01", client: "Agence Urbaine de Casablanca", sector: "santé", title: "L'audit du système d'information", amountHtMad: 5_176_000, startYear: 2021, durationMonths: 12, hasCompletionCertificate: true },
  { id: "REF-12", client: "Ministère de l'Éducation Nationale", sector: "éducation", title: "Plateforme d'échange de données scolaires", amountHtMad: 3_100_000, startYear: 2019, durationMonths: 9, hasCompletionCertificate: false },
];

test("the tender figures are read from the pages", () => {
  const figures = readTenderFigures(pages);
  assert.equal(figures.object, "la mise en œuvre d'une plateforme d'échange et d'interopérabilité");
  assert.equal(figures.buyer, "Office National des Aéroports");
  assert.equal(figures.sector, "transport");
  assert.equal(figures.estimateHt, 5162500.2);
  assert.equal(figures.durationMonths, 10);
});

test("same-sector, same-buyer and close-object contracts are ranked, others are left out", () => {
  const similarities = new Map([["REF-09", 0.71], ["REF-12", 0.52], ["REF-03", 0.3], ["REF-01", 0.1]]);
  const result = compareWithPastContracts({ figures: readTenderFigures(pages), references, similarities, currentYear: 2026 });
  assert.deepEqual(result.similar.map((item) => item.id), ["REF-03", "REF-09", "REF-12"]);
  assert.ok(result.similar[0].reasons.includes("même maître d'ouvrage"));
  assert.ok(result.similar[2].reasons.some((reason) => reason.startsWith("objet proche")));
  const kinds = Object.fromEntries(result.benchmarks.map((item) => [item.kind, item.level]));
  assert.equal(kinds.amount, "ok");
  assert.equal(kinds.duration, "ok");
  assert.equal(kinds.buyer, "ok");
});

test("a tender much larger or shorter than past contracts is flagged", () => {
  const figures = { ...readTenderFigures(pages), estimateHt: 15_000_000, durationMonths: 4 };
  const result = compareWithPastContracts({ figures, references, similarities: new Map(), currentYear: 2026 });
  const levels = Object.fromEntries(result.benchmarks.map((item) => [item.kind, item.level]));
  assert.equal(levels.amount, "watch");
  assert.equal(levels.duration, "watch");
  assert.match(result.benchmarks.find((item) => item.kind === "amount").message, /fois plus gros/);
});

test("no history in the sector is said plainly", () => {
  const figures = { ...readTenderFigures(pages), sector: "énergie", buyer: "Office National de l'Électricité" };
  const result = compareWithPastContracts({ figures, references, similarities: new Map(), currentYear: 2026 });
  assert.equal(result.similar.length, 0);
  assert.ok(result.benchmarks.some((item) => item.kind === "sector" && item.level === "watch"));
});

test("a longer delay than every past contract is information, not « cohérent »", () => {
  const figures = { ...readTenderFigures(pages), durationMonths: 24 };
  const result = compareWithPastContracts({ figures, references, similarities: new Map(), currentYear: 2026 });
  const duration = result.benchmarks.find((item) => item.kind === "duration");
  assert.equal(duration.level, "info");
  assert.match(duration.message, /plus long/);
});

test("a past proposal is named by its client and object", () => {
  assert.equal(
    pastProposalName("MÉMOIRE TECHNIQUE — Office National des Aéroports Objet : La refonte du portail citoyen. Marché exécuté en 2023, durée 8 mois"),
    "Office National des Aéroports — La refonte du portail citoyen",
  );
});
