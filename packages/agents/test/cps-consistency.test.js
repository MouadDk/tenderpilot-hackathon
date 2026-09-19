import assert from "node:assert/strict";
import test from "node:test";
import {
  detectCpsContradictions,
  findDeterministicContradictions,
  acceptVerification,
  parseFrenchNumber,
  validateModelContradiction,
} from "../src/cps-consistency.js";

// Same layout as the organizers' tenders (cover, RC, CPS, price schedule and planning).
function tenderPages(overrides = {}) {
  const value = { coverDelay: "10", cpsDelay: "10", coverDeposit: "93 000.00", cpsDeposit: "93 000.00", estimate: "6 195 000.00",
    ttc: "6 195 000.24", ht: "5 162 500.20", team: "11", clause: "11", finalMilestone: "10", technicalRow: "20",
    deadline: "21/09/2026 à 09h30", session: "21/09/2026 à 10h00", ...overrides };
  return [
    { pageNumber: 1, text: `APPEL D'OFFRES OUVERT\nEstimation du marché   ${value.estimate} MAD TTC\nCautionnement provisoire   ${value.coverDeposit} MAD\nDélai d'exécution   ${value.coverDelay} mois\nDate de la séance publique   ${value.session}` },
    { pageNumber: 2, text: `Article 6 — Critères de jugement des offres Les offres jugées recevables sont notées sur cent points selon la grille suivante. Critère   Éléments appréciés   Points Valeur technique   Méthodologie, compréhension du besoin   40\nÉquipe proposée   Adéquation des profils, expérience   25\nRéférences   Références similaires dans le secteur transport   ${value.technicalRow}\nPrix   Note calculée par la formule prix la plus basse   15` },
    { pageNumber: 3, text: `Une note technique inférieure à soixante points sur les quatre-vingt-cinq points techniques est éliminatoire. Article 7 — Dépôt des plis Les plis doivent parvenir au bureau d'ordre du maître d'ouvrage au plus tard le ${value.deadline}. Tout pli parvenu hors délai est écarté.` },
    { pageNumber: 4, text: `Article 5 — Délai d'exécution Le délai global d'exécution est fixé à ${value.cpsDelay} mois à compter de la date de notification.\nLes délais partiels par jalon sont précisés au planning. Profil   Nombre   Expérience minimale Chef de projet   1   ${value.team} ans\nArchitecte technique   1   9 ans` },
    { pageNumber: 5, text: `7. 10.   Affecter un chef de projet justifiant d'au moins ${value.clause} années d'expérience en conduite de projets comparables. Article 8 — Garantie et cautionnement Le cautionnement provisoire est fixé à ${value.cpsDeposit} dirhams.` },
    { pageNumber: 7, text: `BORDEREAU DES PRIX N°   Désignation   Unité   Quantité   P.U. HT (MAD)   Total HT (MAD) 1   Mise en place du bus   jour   13   79 423.08   1 032 500.04\nTotal HT   ${value.ht}\nTVA 20%   1 032 500.04\nTotal TTC   ${value.ttc} PLANNING PRÉVISIONNEL D'EXÉCUTION Jalon   Livrable   Échéance J1   Mise en place   M+2\nJF   Réception provisoire   M+${value.finalMilestone}` },
  ];
}

test("French numbers are read from words and digits", () => {
  assert.equal(parseFrenchNumber("dix-huit"), 18);
  assert.equal(parseFrenchNumber("quatre-vingt-cinq"), 85);
  assert.equal(parseFrenchNumber("soixante-dix"), 70);
  assert.equal(parseFrenchNumber("93 000.00"), 93000);
  assert.equal(parseFrenchNumber("prestations"), null);
});

test("a consistent tender produces no contradiction", () => {
  assert.deepEqual(findDeterministicContradictions(tenderPages()), []);
});

test("OCR spacing and curly apostrophes do not create a false deadline contradiction", () => {
  const pages = tenderPages({ session: "21/09/2026 à10h00" }).map((page) => ({ ...page, text: page.text.replace(/'/g, "’") }));
  assert.deepEqual(findDeterministicContradictions(pages), []);
});

const planted = [
  ["execution delay", { cpsDelay: "12" }, "Délai d'exécution", [1, 4]],
  ["planning beyond the delay", { finalMilestone: "12" }, "Planning et délai d'exécution", [1, 7]],
  ["provisional deposit", { cpsDeposit: "120 000.00" }, "Cautionnement provisoire", [1, 5]],
  ["estimate vs price schedule", { estimate: "7 500 000.00" }, "Estimation et bordereau des prix", [1, 7]],
  ["price schedule arithmetic", { ht: "4 000 000.00" }, "Calcul du bordereau des prix", [7, 7]],
  ["project manager experience", { clause: "13" }, "Expérience du chef de projet", [4, 5]],
  ["grading grid total", { technicalRow: "25" }, "Grille de notation", [2, 2]],
  ["deadline after the session", { deadline: "22/09/2026 à 09h30" }, "Date limite de dépôt", [3, 1]],
];

for (const [name, overrides, subject, pages] of planted) {
  test(`a planted contradiction is caught: ${name}`, () => {
    const found = findDeterministicContradictions(tenderPages(overrides));
    const item = found.find((contradiction) => contradiction.subject === subject);
    assert.ok(item, `expected « ${subject} » in ${JSON.stringify(found.map((entry) => entry.subject))}`);
    assert.deepEqual(item.sources.map((source) => source.page), pages);
    assert.equal(item.detectedBy, "code");
    assert.ok(item.question.endsWith("?"));
    for (const source of item.sources.filter((entry) => entry.page !== 2)) {
      const text = tenderPages(overrides).find((page) => page.pageNumber === source.page).text.replace(/\s+/g, " ");
      assert.ok(text.includes(source.quote), `quote « ${source.quote} » is verbatim on page ${source.page}`);
    }
  });
}

test("a delay per lot is not compared with the global delay", () => {
  const pages = tenderPages();
  pages[3].text += " Le délai d'exécution de 3 mois pour le lot 1 court à compter de l'ordre de service.";
  assert.deepEqual(findDeterministicContradictions(pages), []);
});

const requirements = [
  { id: "r1", statement: "La sous-traitance est admise dans la limite de 30 % du montant du marché.", sourcePage: 5, sourceExcerpt: "La sous-traitance partielle est admise dans la limite de trente pour cent du montant du marché" },
  { id: "r2", statement: "La sous-traitance est interdite.", sourcePage: 9, sourceExcerpt: "Toute sous-traitance est interdite" },
  { id: "r3", statement: "Produire une attestation fiscale.", sourcePage: 2, sourceExcerpt: "Produire une attestation fiscale délivrée depuis moins de trois mois" },
  { id: "r4", statement: "Délai de paiement de 60 jours.", sourcePage: 5, sourceExcerpt: "Le délai de paiement est de soixante jours" },
  { id: "r5", statement: "Délai de paiement de 90 jours.", sourcePage: 11, sourceExcerpt: "Le délai de paiement est de quatre-vingt-dix jours" },
];
const byId = new Map(requirements.map((item) => [item.id, item]));

test("the code keeps a model contradiction it can see: opposite permissions or different values", () => {
  const permission = validateModelContradiction({ requirementIds: ["r1", "r2"], subject: "Sous-traitance", explanation: "Admise page 5, interdite page 9.", confidence: 0.95 }, byId);
  assert.equal(permission.detectedBy, "model");
  assert.equal(permission.confidence, 0.8);
  assert.deepEqual(permission.sources.map((source) => source.page), [5, 9]);
  const payment = validateModelContradiction({ requirementIds: ["r4", "r5"], subject: "Délai de paiement", confidence: 0.7 }, byId);
  assert.ok(payment);
});

test("the code rejects model contradictions without a shared subject, unknown ids or equal values", () => {
  assert.equal(validateModelContradiction({ requirementIds: ["r1", "r3"], subject: "x" }, byId), null);
  assert.equal(validateModelContradiction({ requirementIds: ["r1", "missing"], subject: "x" }, byId), null);
  assert.equal(validateModelContradiction({ requirementIds: ["r4", "r4"], subject: "x" }, byId), null);
  const same = new Map([...byId, ["r6", { ...requirements[3], id: "r6", sourcePage: 12, sourceExcerpt: "Le délai de paiement est fixé à 60 jours" }]]);
  assert.equal(validateModelContradiction({ requirementIds: ["r4", "r6"], subject: "Délai" }, same), null);
});

test("a model failure keeps the deterministic findings", async () => {
  const modelClient = { findContradictions: async () => { throw new Error("timeout"); } };
  const result = await detectCpsContradictions({ pages: tenderPages({ cpsDelay: "12" }), requirements, modelClient });
  assert.equal(result.contradictions.length, 1);
  assert.equal(result.meta.modelError, "timeout");
});

// The false positive found on the 80-page CPS: same sentence template, two different deliverables.
const keysDoc = { id: "k", statement: "Livrer la documentation des clés d'accès 2 semaines avant la recette.", sourcePage: 29, sourceExcerpt: "Le titulaire est tenu de livrer la documentation relative à la gestion des clés d'accès au plus tard 2 semaines avant la recette provisoire." };
const versionsDoc = { id: "v", statement: "Livrer la documentation des versions d'API 4 semaines avant la recette.", sourcePage: 34, sourceExcerpt: "Le titulaire est tenu de livrer la documentation relative à la gestion des versions d'API au plus tard 4 semaines avant la recette provisoire." };
const templatePair = new Map([["k", keysDoc], ["v", versionsDoc]]);

test("shared template words pass the first check, so a verifier is needed", () => {
  assert.ok(validateModelContradiction({ requirementIds: ["k", "v"], subject: "Documentation des versions d'API" }, templatePair));
});

test("the code accepts a verdict only when both objects are copied verbatim and match", () => {
  const candidate = validateModelContradiction({ requirementIds: ["k", "v"], subject: "Documentation" }, templatePair);
  assert.equal(acceptVerification({ sameObject: false, objectA: "", objectB: "" }, candidate), false);
  // A verifier claiming the same object with a phrase that is not on page 29 is refused.
  assert.equal(acceptVerification({ sameObject: true, objectA: "gestion des versions d'API", objectB: "gestion des versions d'API" }, candidate), false);
  const payment = validateModelContradiction({ requirementIds: ["r4", "r5"], subject: "Délai de paiement" }, byId);
  assert.equal(acceptVerification({ sameObject: true, objectA: "délai de paiement", objectB: "délai de paiement" }, payment), true);
});

test("a candidate the verifier rejects or cannot check is dropped", async () => {
  const modelClient = {
    findContradictions: async () => [
      { requirementIds: ["k", "v"], subject: "Documentation", explanation: "", question: "", confidence: 0.9 },
      { requirementIds: ["r4", "r5"], subject: "Délai de paiement", explanation: "", question: "", confidence: 0.9 },
      { requirementIds: ["r1", "r2"], subject: "Sous-traitance", explanation: "", question: "", confidence: 0.9 },
    ],
    verifyContradiction: async ({ left }) => {
      if (/clés d'accès/.test(left)) return { sameObject: false, objectA: "", objectB: "" };
      if (/sous-traitance/i.test(left)) throw new Error("timeout");
      return { sameObject: true, objectA: "délai de paiement", objectB: "délai de paiement" };
    },
  };
  const all = [...requirements, keysDoc, versionsDoc];
  const result = await detectCpsContradictions({ pages: tenderPages(), requirements: all, modelClient });
  assert.deepEqual(result.contradictions.map((item) => item.subject), ["Délai de paiement"]);
  assert.equal(result.meta.modelValidated, 3);
  assert.equal(result.meta.modelKept, 1);
});
