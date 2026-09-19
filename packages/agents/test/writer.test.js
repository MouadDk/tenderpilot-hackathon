import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import {
  assignRequirementsToSections,
  buildSectionRecord,
  createWriterGraph,
  dropFalseGaps,
  falseGapReason,
  evaluateDeterministicRequirement,
  factualNumbers,
  parseTeamComposition,
  pastProposalLabel,
  planStaffing,
  SECTION_PLAN,
  validateSectionDraft,
} from "../src/index.js";

const tenderId = randomUUID();
function requirement(statement, overrides = {}) {
  return {
    id: randomUUID(), tenderId, statement, category: "technical", severity: "mandatory",
    sourcePage: 4, sourceExcerpt: statement, confidence: 1, ...overrides,
  };
}

const evidence = [
  { id: "001987654000073", kind: "company_profile", label: "ATLAS", content: "Effectif permanent: 84 personnes. Certifications détenues: ISO 9001:2015, ISO 27001:2022, Qualiopi." },
  { id: "REF-03", kind: "reference_project", label: "Portail", content: "Client: Office National des Aéroports. Montant HT: 6424000 MAD. Année de début: 2023. Durée: 8 mois." },
  { id: "CV-01", kind: "team_member", label: "C.Y. — Chef de projet", content: "C.Y., Chef de projet, 12 ans d'expérience. Certifications: ITIL v4, PMP." },
];
const teamRequirement = requirement("Affecter un chef de projet justifiant d'au moins 13 années d'expérience.", { category: "team" });

function draft(paragraphs, extra = {}) {
  return { paragraphs, addressedRequirementIds: [], missingItems: [], ...extra };
}

test("numbers are normalized across French thousands separators", () => {
  assert.deepEqual(factualNumbers("un montant de 6 424 000 MAD en 2023"), ["6424000", "2023"]);
  assert.deepEqual(factualNumbers("[À COMPLÉTER : 3 ingénieurs de 14 ans]"), []);
});

test("a grounded draft passes validation", () => {
  const violations = validateSectionDraft(draft([
    { text: "Notre chef de projet C.Y. cumule 12 ans d'expérience et est certifié PMP.", sourceIds: ["CV-01"] },
    { text: "Nous avons réalisé pour l'Office National des Aéroports un portail de 6 424 000 MAD HT en 2023.", sourceIds: ["REF-03"] },
    { text: "Le marché exige un chef de projet de 13 ans d'expérience. [À COMPLÉTER : profil de 13 ans]", sourceIds: [] },
  ]), { evidence, requirements: [teamRequirement] });
  assert.deepEqual(violations, []);
});

test("invented numbers, sources and identifiers are rejected", () => {
  const violations = validateSectionDraft(draft([
    { text: "Notre chef de projet cumule 15 ans d'expérience.", sourceIds: ["CV-01"] },
    { text: "Voir la référence REF-03.", sourceIds: ["REF-99"] },
  ]), { evidence, requirements: [teamRequirement] });
  assert.ok(violations.some((item) => /15/.test(item)));
  assert.ok(violations.some((item) => /REF-99/.test(item)));
  assert.ok(violations.some((item) => /identifiant interne/.test(item)));
});

test("a certification the company does not hold is rejected", () => {
  const violations = validateSectionDraft(draft([
    { text: "Nous sommes certifiés ISO 45001.", sourceIds: ["001987654000073"] },
  ]), { evidence, requirements: [] });
  assert.ok(violations.some((item) => /ISO 45001/.test(item)));
});

test("claiming an administrative attestation is valid is rejected", () => {
  const violations = validateSectionDraft(draft([
    { text: "Notre attestation CNSS est en cours de validité.", sourceIds: [] },
  ]), { evidence, requirements: [] });
  assert.ok(violations.some((item) => /pièce administrative/.test(item)));
});

test("requirements are routed to the matching proposal section", () => {
  const sections = assignRequirementsToSections([
    teamRequirement,
    requirement("La composition minimale est : 1 chef de projet (10 ans), 1 ingénieur qualité (4 ans).", { category: "team" }),
    requirement("Justifier d'au moins 2 références dans le secteur transport.", { category: "reference", severity: "eliminatory" }),
    requirement("Livrer la réception provisoire à l'échéance M+10.", { category: "schedule" }),
    requirement("Présenter la liste des moyens matériels et logiciels.", { category: "technical" }),
    requirement("Produire une attestation fiscale.", { category: "administrative" }),
    requirement("Chiffre d'affaires annuel moyen supérieur à 5 000 000 MAD.", { category: "financial" }),
  ]);
  assert.equal(sections.get("team").length, 2);
  assert.equal(sections.get("quality").length, 0);
  assert.equal(sections.get("references").length, 1);
  assert.equal(sections.get("planning").length, 1);
  assert.equal(sections.get("means").length, 1);
  const commitments = assignRequirementsToSections([
    requirement("Le délai de paiement est de soixante jours à compter de la réception de la facture.", { category: "schedule" }),
    requirement("Le titulaire doit fournir les livrables suivants : procès-verbal de recette et rapport.", { category: "technical" }),
  ]);
  assert.equal(commitments.get("understanding").length, 1);
  assert.equal(commitments.get("planning").length, 1);
  const routed = [...sections.values()].flat().map((item) => item.statement);
  assert.ok(!routed.some((statement) => /attestation fiscale|Chiffre d'affaires/.test(statement)));
});

test("the Writer retries once with validator feedback, then accepts the corrected draft", async () => {
  const calls = [];
  const modelClient = {
    model: "fake",
    async draft({ feedback }) {
      calls.push(feedback);
      return calls.length === 1
        ? draft([{ text: "Notre chef de projet cumule 20 ans d'expérience.", sourceIds: ["CV-01"] }])
        : draft([{ text: "Notre chef de projet cumule 12 ans d'expérience.", sourceIds: ["CV-01"] }]);
    },
  };
  const input = { section: SECTION_PLAN[3], evidence, requirements: [teamRequirement], tenderObject: "" };
  const result = await createWriterGraph({ modelClient }).invoke({ input });
  assert.equal(calls.length, 2);
  assert.match(calls[1], /20/);
  assert.deepEqual(result.violations, []);
  const record = buildSectionRecord({
    section: SECTION_PLAN[3], order: 3, proposalId: randomUUID(), draft: result.draft,
    violations: result.violations, evidence, requirements: [teamRequirement],
  });
  assert.equal(record.status, "generated");
  assert.deepEqual(record.evidenceSources.map((item) => item.id), ["CV-01"]);
});

const cvs = [
  { id: "CV-01", initials: "C.Y.", role: "Chef de projet", yearsExperience: 12 },
  { id: "CV-02", initials: "E.Q.", role: "Architecte technique", yearsExperience: 14 },
  { id: "CV-03", initials: "X.L.", role: "Ingénieur de développement", yearsExperience: 12 },
  { id: "CV-11", initials: "P.A.", role: "Ingénieur de développement", yearsExperience: 14 },
  { id: "CV-04", initials: "C.I.", role: "Ingénieur qualité", yearsExperience: 11 },
];

test("team compositions are parsed from digit and word counts", () => {
  assert.deepEqual(
    parseTeamComposition("Le titulaire doit mobiliser une équipe dont la composition minimale est : 1 chef de projet (10 ans d’expérience minimale), 1 architecte technique (10 ans d’expérience minimale), 3 ingénieurs de développement (4 ans), 1 ingénieur qualité (3 ans)."),
    [
      { role: "chef de projet", count: 1, minimumYears: 10 },
      { role: "architecte technique", count: 1, minimumYears: 10 },
      { role: "ingenieurs de developpement", count: 3, minimumYears: 4 },
      { role: "ingenieur qualite", count: 1, minimumYears: 3 },
    ],
  );
  assert.deepEqual(
    parseTeamComposition("Le titulaire doit mobiliser une équipe dédiée composée au minimum d'un chef de projet (14 ans d'expérience), cinq ingénieurs de développement (5 ans)")
      .map(({ role, count }) => [role, count]),
    [["chef de projet", 1], ["ingenieurs de developpement", 5]],
  );
  assert.deepEqual(
    parseTeamComposition("composition minimale : 1 chef de projet avec 6 ans d'expérience, 2 ingénieurs de développement avec 5 ans d'expérience")
      .map(({ role, count, minimumYears }) => [role, count, minimumYears]),
    [["chef de projet", 1, 6], ["ingenieurs de developpement", 2, 5]],
  );
});

test("the staffing plan assigns real CVs and exposes the shortfall", () => {
  const plan = planStaffing(parseTeamComposition("1 chef de projet (10 ans), 3 ingénieurs de développement (4 ans)"), cvs);
  assert.deepEqual(plan[0].assigned.map((member) => member.id), ["CV-01"]);
  assert.deepEqual(plan[1].assigned.map((member) => member.id), ["CV-11", "CV-03"]);
  assert.equal(plan[1].shortfall, 1);
});

test("the team composition check is deterministic in the Qualifier", () => {
  const req = requirement("La composition minimale est : 1 chef de projet (10 ans), 3 ingénieurs de développement (4 ans).", { category: "team" });
  const result = evaluateDeterministicRequirement(req, { profile: null, documents: [], references: [], team: cvs }, {});
  assert.equal(result.status, "not_satisfied");
  assert.ok(result.reason.includes("ingénieurs de développement : 2 CV pour 3 demandé(s) (4 ans minimum)"));
});

test("a known gap must be flagged and never hidden by a blanket compliance claim", () => {
  const staffingPlan = [{ role: "ingenieurs de developpement", required: 3, minimumYears: 4, assigned: [], missing: 1 }];
  const hidden = validateSectionDraft(draft([
    { text: "La composition de notre équipe répond à l'ensemble des exigences du marché.", sourceIds: [] },
  ]), { evidence, requirements: [teamRequirement], staffingPlan });
  assert.ok(hidden.some((item) => /non signalé/.test(item)));
  assert.ok(hidden.some((item) => /toutes les exigences/.test(item)));

  const honest = validateSectionDraft(draft([
    { text: "[À COMPLÉTER : 1 ingénieur de développement supplémentaire]", sourceIds: [] },
  ], { missingItems: ["1 ingénieur de développement supplémentaire"] }), { evidence, requirements: [teamRequirement], staffingPlan });
  assert.deepEqual(honest, []);
});

test("past proposal labels keep only the title before the object", () => {
  assert.equal(
    pastProposalLabel("MÉMOIRE TECHNIQUE — Office National des Aéroports Objet : La refonte du portail citoyen. Marché exécuté en 2023"),
    "MÉMOIRE TECHNIQUE — Office National des Aéroports",
  );
  assert.ok(pastProposalLabel("x".repeat(200)).length <= 90);
});

test("a section with missing evidence is marked for human review", () => {
  const record = buildSectionRecord({
    section: SECTION_PLAN[3], order: 3, proposalId: randomUUID(),
    draft: draft([{ text: "[À COMPLÉTER : chef de projet de 13 ans]", sourceIds: [] }], { missingItems: ["chef de projet de 13 ans"] }),
    violations: [], evidence, requirements: [teamRequirement],
  });
  assert.equal(record.status, "needs_review");
  assert.deepEqual(record.missingItems, ["chef de projet de 13 ans"]);
});

test("a section far over its word budget is sent back for a shorter version", () => {
  const long = draft([{ text: Array.from({ length: 120 }, () => "mot").join(" "), sourceIds: [] }]);
  const violations = validateSectionDraft(long, { evidence, requirements: [], maxWords: 80 });
  assert.ok(violations.some((item) => /Section trop longue \(120 mots pour 80 visés\)/.test(item)));
  assert.deepEqual(validateSectionDraft(long, { evidence, requirements: [], maxWords: 100 }).filter((item) => /trop longue/.test(item)), []);
});

test("a duration from the tender listed as missing is sent back as a commitment", () => {
  const planning = requirement("Conception UX et maquettage : 28 jours. Développement iOS et Android : 37 unités.", { category: "schedule" });
  const listed = draft([{ text: "Nous réaliserons la conception UX.", sourceIds: [] }], {
    missingItems: ["preuve directe de réalisation de la conception UX et du maquettage en 28 jours"],
  });
  const violations = validateSectionDraft(listed, { evidence, requirements: [planning] });
  assert.ok(violations.some((item) => /engagement à formuler/.test(item)));
  const realGap = draft([{ text: "[À COMPLÉTER : 2 références en santé]", sourceIds: [] }], { missingItems: ["2 références en santé"] });
  assert.deepEqual(validateSectionDraft(realGap, { evidence, requirements: [planning] }).filter((item) => /engagement/.test(item)), []);
});

test("deliverables, milestones and grading rules are commitments, real gaps stay accepted", () => {
  const tender = requirement("Lot 1 : cartographie, livrable Rapport de cartographie, échéance M+2. Valeur technique quatre-vingt-cinq points.", { category: "technical" });
  const check = (item) => validateSectionDraft(
    draft([{ text: `[À COMPLÉTER : ${item}]`, sourceIds: [] }], { missingItems: [item] }),
    { evidence, requirements: [tender] },
  ).some((violation) => /engagement à formuler/.test(violation));
  assert.equal(check("preuve de fourniture du rapport de cartographie et du plan de remédiation"), true);
  assert.equal(check("livraison de la cartographie du SI à M+2"), true);
  assert.equal(check("preuve de support de formation"), true);
  assert.equal(check("expliciter le critère d'évaluation selon la valeur technique"), true);
  assert.equal(check("preuve de réalisation et livraison de la cartographie du système d'information et des tests d'intrusion"), true);
  assert.equal(check("aucune référence dans le secteur santé, 2 références exigées"), false);
  // An attestation is a submission piece, tracked as an action before submission.
  assert.equal(check("fournir les attestations de bonne exécution de deux références"), true);
  assert.equal(check("CV d'un chef de projet justifiant de 13 ans d'expérience"), false);
  assert.equal(check("liste détaillée des équipements matériels et logiciels affectés au marché"), false);
});

test("deliverables phrased as 'remis' or 'livrables', and reference claims outside the references section, are refused", () => {
  const planning = requirement("Lot 4 : plan de remédiation, échéance M+6.", { category: "schedule" });
  const refused = (item, sectionKey) => validateSectionDraft(
    draft([{ text: `[À COMPLÉTER : ${item}]`, sourceIds: [] }], { missingItems: [item] }),
    { evidence, requirements: [planning], sectionKey },
  ).some((violation) => /engagement à formuler|section « Références similaires »/.test(violation));
  const planningGap = "aucune référence ne mentionne la cartographie ou le plan de remédiation comme livrables réalisés ou remis à échéance";
  assert.equal(refused(planningGap, "planning"), true);
  assert.equal(refused("aucune référence en maintenance applicative", "understanding"), true);
  assert.equal(refused("aucune référence dans le secteur santé, 2 références exigées", "references"), false);
  assert.equal(refused("liste des moyens matériels et logiciels affectés au marché", "means"), false);
  assert.equal(refused("CV d'un chef de projet justifiant de 13 ans, ou une référence comparable", "team"), false);
});

test("an experience gap on a role the staffing plan covers is refused, a real shortfall is kept", () => {
  const staffingPlan = [
    { role: "chef de projet", required: 1, minimumYears: 10, assigned: [{ id: "CV-01", initials: "C.Y.", yearsExperience: 12 }], missing: 0 },
    { role: "ingenieurs de developpement", required: 3, minimumYears: 4, assigned: [], missing: 1 },
  ];
  const violationsFor = (item) => validateSectionDraft(
    draft([{ text: `[À COMPLÉTER : ${item}]`, sourceIds: [] }], { missingItems: [item] }),
    { evidence, requirements: [], staffingPlan, sectionKey: "team" },
  );
  assert.ok(violationsFor("preuve de conduite de projets comparables par le chef de projet").some((item) => /couvert par le plan d'affectation/.test(item)));
  assert.ok(!violationsFor("1 ingénieur de développement supplémentaire avec 4 ans d'expérience").some((item) => /couvert par le plan d'affectation/.test(item)));
});

test("false gaps are removed by code, with their markers; real gaps stay", () => {
  const tender = requirement("Livrables : rapport d'audit, plan de remédiation, échéance M+3.", { category: "technical" });
  const promise = "preuve de réalisation effective de rapports d'audit et de plan de remédiation sur des missions similaires";
  const real = "liste précise des outils matériels et logiciels affectés au marché";
  const { draft: cleaned, dropped } = dropFalseGaps(draft([
    { text: "Nous remettrons un rapport d'audit et un plan de remédiation.", sourceIds: [] },
    { text: `[À COMPLÉTER : ${promise}]`, sourceIds: [] },
    { text: `Outils : [À COMPLÉTER : ${real}]`, sourceIds: [] },
  ], { missingItems: [promise, real] }), { requirements: [tender], sectionKey: "methodology" });
  assert.deepEqual(dropped, [promise]);
  assert.deepEqual(cleaned.missingItems, [real]);
  assert.equal(cleaned.paragraphs.length, 2);
  assert.ok(cleaned.paragraphs[1].text.includes(real));
  assert.ok(!JSON.stringify(cleaned).includes("missions similaires"));
});

test("the Writer graph removes a false gap the model keeps writing, so the section is not blocked", async () => {
  const promise = "preuve de livraison du rapport d'audit";
  const modelClient = {
    async draft() {
      return { paragraphs: [{ text: `Nous remettrons le rapport. [À COMPLÉTER : ${promise}]`, sourceIds: [] }], addressedRequirementIds: [], missingItems: [promise] };
    },
  };
  const result = await createWriterGraph({ modelClient }).invoke({
    input: { section: { key: "methodology", title: "Méthodologie", maxWords: 200 }, requirements: [], evidence, findings: [] },
  });
  assert.deepEqual(result.draft.missingItems, []);
  assert.deepEqual(result.violations, []);
  assert.equal(result.attempt, 1);
});

test("contract clauses and attestations are not gaps of the proposal text", () => {
  const isFalse = (item) => Boolean(falseGapReason(item, { sectionKey: "team" }));
  assert.equal(isFalse("preuve de procédure de remplacement avec accord écrit préalable et équivalence de profil"), true);
  assert.equal(isFalse("preuve d'engagement ou procédure de maintien de la composition de l'équipe pendant toute la durée du marché"), true);
  assert.equal(isFalse("attestation de bonne exécution manquante pour deux références"), true);
  // A missing number of references stays a real gap, even when it mentions attestations.
  assert.equal(isFalse("2 références supplémentaires dans le secteur énergie avec attestations de bonne exécution"), false);
  assert.equal(isFalse("références supplémentaires attestées dans le secteur énergie"), false);
  assert.equal(isFalse("2 ingénieurs de développement supplémentaires, 5 ans d'expérience minimum chacun"), false);
  assert.equal(isFalse("1 ingénieur sécurité, 16 ans d'expérience minimum"), false);
});

test("a gap listed but missing from the text gets its marker, and evidence commentary is removed", () => {
  const listed = "[À COMPLÉTER : liste des moyens matériels et logiciels affectés à l'audit]";
  const { draft: cleaned } = dropFalseGaps(draft([
    { text: "Nous appliquerons notre plan qualité. Toutefois, les preuves disponibles ne détaillent pas les moyens matériels utilisés.", sourceIds: [] },
  ], { missingItems: [listed] }), { sectionKey: "means" });
  assert.deepEqual(cleaned.missingItems, ["liste des moyens matériels et logiciels affectés à l'audit"]);
  const text = cleaned.paragraphs.map((paragraph) => paragraph.text).join("\n");
  assert.ok(text.includes("[À COMPLÉTER : liste des moyens matériels et logiciels affectés à l'audit]"));
  assert.ok(!/preuves disponibles/.test(text));
  assert.ok(text.startsWith("Nous appliquerons notre plan qualité."));
});

test("a gap already shown in the text is not added twice", () => {
  const { draft: cleaned } = dropFalseGaps(draft([
    { text: "Outils : [À COMPLÉTER : liste des outils]", sourceIds: [] },
  ], { missingItems: ["liste des outils"] }), { sectionKey: "means" });
  assert.equal(cleaned.paragraphs.length, 1);
});

test("requirement ids placed among the sources are moved to the addressed requirements", () => {
  const req = requirement("Présenter la compréhension du besoin.", { category: "other" });
  const { draft: cleaned } = dropFalseGaps(draft([
    { text: "Nous avons compris le besoin.", sourceIds: [req.id, "CV-01"] },
  ]), { requirements: [req], sectionKey: "understanding" });
  assert.deepEqual(cleaned.paragraphs[0].sourceIds, ["CV-01"]);
  assert.deepEqual(cleaned.addressedRequirementIds, [req.id]);
});

test("the grading grid is routed to no proposal section", () => {
  const grading = requirement("Une note technique inférieure à soixante-cinq points sur les quatre-vingt-cinq points techniques est éliminatoire.", { category: "technical" });
  assert.equal(assignRequirementsToSections([grading]).get("methodology").length, 0);
});

test("each paragraph keeps its own sources, aligned with the stored text", () => {
  const record = buildSectionRecord({
    section: SECTION_PLAN.find((item) => item.key === "references"),
    order: 4,
    proposalId: "00000000-0000-4000-8000-000000000001",
    draft: draft([
      { text: "Pour l'Office National des Aéroports, nous avons refondu le portail citoyen en 2023.", sourceIds: ["REF-03"] },
      { text: "   ", sourceIds: ["CV-01"] },
      { text: "Notre chef de projet C.Y. cumule 12 ans d'expérience.", sourceIds: ["CV-01", "CV-01", "UNKNOWN"] },
      { text: "Nous nous engageons à respecter les délais.", sourceIds: [] },
    ]),
    violations: [],
    evidence,
    requirements: [],
  });
  assert.equal(record.content.split("\n\n").length, 3);
  assert.deepEqual(record.paragraphSources.map((sources) => sources.map((source) => source.id)), [["REF-03"], ["CV-01"], []]);
});
