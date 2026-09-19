import React from "react";

/**
 * The execution record of one agent, read from its real run: model, prompt version,
 * attempts, duration, and the counters the agent itself reported. Nothing here is written
 * in advance — when an agent has not run yet, the panel says exactly that instead of
 * showing a number. The same rule as everywhere else in TenderPilot: no fact without a
 * source, and the source here is the run stored in Postgres.
 */

const AGENT_DOSSIER = {
  ingest: {
    engine: "pdfjs-dist · PaddleOCR, repli Tesseract",
    reads: "Le PDF déposé, page par page.",
    produces: "Un texte par page, avec son numéro et la position des lignes.",
    guardrailTitle: "Une page illisible est déclarée, jamais devinée",
    guardrailDesc:
      "Une page sans couche texte est rendue en image puis océrisée. Si le résultat reste illisible, la page est marquée non lue : aucune exigence n'en sera tirée, et elle vous est signalée.",
  },
  extract: {
    engine: "GPT-4.1 · validateur de citations en code",
    reads: "Trois pages de l'avis à la fois, avec leurs numéros.",
    produces: "Des exigences typées (éliminatoire, obligatoire, optionnelle), chacune avec sa page et sa citation exacte.",
    guardrailTitle: "Citation introuvable, exigence rejetée",
    guardrailDesc:
      "Le code recherche chaque citation mot pour mot dans la page citée. En cas d'échec, une relecture est demandée au modèle, puis l'exigence est rejetée et n'est jamais enregistrée.",
  },
  qualify: {
    engine: "Règles en code · GPT-5.5 sur les cas de jugement · RAG pgvector",
    reads: "Chaque exigence, le profil de l'entreprise, et les passages retrouvés par recherche sémantique.",
    produces: "Un verdict par exigence avec sa preuve, puis la décision Go / No-Go et la liste des blocages.",
    guardrailTitle: "La décision est calculée par le code",
    guardrailDesc:
      "Chiffre d'affaires, effectif, certifications détenues, références par secteur, expérience du chef de projet et dates des attestations sont vérifiés en code. Une source que le modèle n'a pas reçue ramène son verdict à « inconnu ».",
  },
  decision: {
    engine: "LangGraph · interrupt() et checkpoint Postgres",
    reads: "Le résultat du Qualifier.",
    produces: "La poursuite vers le Writer, ou une question posée à l'humain.",
    guardrailTitle: "L'humain tranche avant toute rédaction",
    guardrailDesc:
      "Si la décision n'est pas Go, le graphe s'interrompt et attend votre réponse. L'état est sauvegardé : après un redémarrage, l'analyse reprend au même point sans refaire les étapes terminées.",
  },
  write: {
    engine: "GPT-4.1 · validateur de rédaction en code",
    reads: "Une section à la fois : ses exigences, les constats du Qualifier, et uniquement les preuves internes autorisées.",
    produces: "Des paragraphes reliés à leurs sources, et les manques signalés en clair.",
    guardrailTitle: "Un manque est marqué « à compléter », jamais inventé",
    guardrailDesc:
      "Le code vérifie que chaque chiffre et chaque certification figurent dans les preuves citées. Après une correction automatique, une section encore fautive passe « à revoir » et revient à l'humain.",
  },
  compliance: {
    engine: "Règles en code · GPT-5.5 en relecture",
    reads: "Chaque section rédigée, ses exigences et les sources qu'elle cite.",
    produces: "Des constats de conformité, des réparations commandées au Writer, et le verrou de validation.",
    guardrailTitle: "Validation refusée tant qu'un point bloquant reste ouvert",
    guardrailDesc:
      "Une citation du modèle qui ne figure pas mot pour mot dans la section est écartée. Les pièces manquantes et les marqueurs « à compléter » sont contrôlés en code, et le verrou final n'est pas négociable.",
  },
};

const STATUS_WORDS = {
  done: "Terminé",
  skipped: "Réutilisé (résultat déjà à jour)",
  running: "En cours",
  waiting: "En attente de votre réponse",
  failed: "En échec",
  pending: "Pas encore lancé",
};

function seconds(from, to) {
  if (!from || !to) return null;
  const ms = new Date(to).getTime() - new Date(from).getTime();
  if (!Number.isFinite(ms) || ms < 0) return null;
  return ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`;
}

function clock(value) {
  if (!value) return null;
  return new Date(value).toLocaleTimeString("fr-FR");
}

/** The counters each agent actually reported. No run, no counter: nothing is shown. */
function runFacts(agentKey, run, context) {
  const facts = [];
  if (agentKey === "ingest") {
    if (context?.pageCount) facts.push(["Pages du document", `${context.pageCount}`]);
    if (context?.unreadablePages?.length) {
      facts.push(["Pages non lues", `${context.unreadablePages.length} (page ${context.unreadablePages.join(", ")})`]);
    } else if (context?.pageCount) {
      facts.push(["Pages non lues", "aucune"]);
    }
    return facts;
  }
  if (!run) return facts;
  if (run.model) facts.push(["Modèle", run.model]);
  if (run.promptVersion) facts.push(["Version du prompt", run.promptVersion]);
  if (agentKey === "extract") {
    if (run.inputPages?.length) facts.push(["Pages transmises", `${run.inputPages.length}`]);
    if (run.requirementsTotal !== undefined) facts.push(["Exigences proposées", `${run.requirementsTotal}`]);
    if (run.requirementsAccepted !== undefined) facts.push(["Retenues après vérification", `${run.requirementsAccepted}`]);
    if (run.requirementsTotal !== undefined && run.requirementsAccepted !== undefined) {
      facts.push(["Rejetées (citation introuvable)", `${run.requirementsTotal - run.requirementsAccepted}`]);
    }
  }
  if (agentKey === "qualify") {
    if (run.requirementsTotal !== undefined) facts.push(["Exigences confrontées", `${run.requirementsTotal}`]);
    if (run.deterministicMatches !== undefined) facts.push(["Tranchées par une règle en code", `${run.deterministicMatches}`]);
    if (run.semanticMatches !== undefined) facts.push(["Jugées par le modèle sur preuves", `${run.semanticMatches}`]);
  }
  if (agentKey === "write") {
    if (run.sectionsTotal !== undefined) facts.push(["Sections au plan", `${run.sectionsTotal}`]);
    if (run.sectionsGenerated !== undefined) facts.push(["Sections rédigées", `${run.sectionsGenerated}`]);
    if (run.sectionsProtected !== undefined) facts.push(["Sections protégées (corrigées par vous)", `${run.sectionsProtected}`]);
  }
  if (agentKey === "compliance") {
    if (run.rounds !== undefined) facts.push(["Tours de correction", `${run.rounds}`]);
    if (run.sectionsRepaired !== undefined) facts.push(["Sections réparées automatiquement", `${run.sectionsRepaired}`]);
    if (run.openBlocking !== undefined) facts.push(["Points bloquants encore ouverts", `${run.openBlocking}`]);
  }
  return facts;
}

/** Two real anchors: what the agent received when it started, what it had produced when it ended. */
function timeline(agentKey, step, run, context) {
  if (!step || step.status === "pending") return [];
  const entries = [];
  const started = run?.startedAt ?? step.startedAt;
  const ended = run?.completedAt ?? step.completedAt;
  const dossier = AGENT_DOSSIER[agentKey];

  entries.push({
    time: clock(started) ?? "début",
    type: "info",
    text: dossier?.reads ?? "Entrée reçue de l'Orchestrator.",
  });

  if (step.attempts > 1) {
    entries.push({
      time: "relance",
      type: "warning",
      text: `L'Orchestrator a relancé cette étape : ${step.attempts} tentatives au total.`,
    });
  }

  if (["done", "skipped", "failed"].includes(step.status)) {
    const duration = seconds(started, ended);
    entries.push({
      time: clock(ended) ?? "fin",
      type: step.status === "failed" ? "warning" : "success",
      text: step.message
        ? `${step.message}${duration ? ` (${duration})` : ""}`
        : `Étape terminée${duration ? ` en ${duration}` : ""}.`,
    });
  }

  if (agentKey === "ingest" && context?.unreadablePages?.length) {
    entries.push({
      time: "garde-fou",
      type: "warning",
      text: `Page(s) ${context.unreadablePages.join(", ")} déclarée(s) illisible(s) : aucune exigence n'en a été tirée.`,
    });
  }
  if (agentKey === "extract" && run?.requirementsTotal !== undefined && run?.requirementsAccepted !== undefined) {
    const rejected = run.requirementsTotal - run.requirementsAccepted;
    entries.push({
      time: "garde-fou",
      type: rejected > 0 ? "warning" : "success",
      text: rejected > 0
        ? `${rejected} exigence(s) rejetée(s) : leur citation est introuvable dans la page citée.`
        : "Toutes les citations ont été retrouvées mot pour mot dans la page citée.",
    });
  }
  if (agentKey === "compliance" && run?.openBlocking !== undefined) {
    entries.push({
      time: "verrou",
      type: run.openBlocking > 0 ? "warning" : "success",
      text: run.openBlocking > 0
        ? `Validation du mémoire refusée : ${run.openBlocking} point(s) bloquant(s) ouvert(s).`
        : "Aucun point bloquant ouvert : la validation humaine est possible.",
    });
  }
  return entries;
}

export function AgentReasoningModal({ agentKey, agent, step, run = null, context = null, onClose }) {
  if (!agent) return null;
  const dossier = AGENT_DOSSIER[agentKey] ?? {};
  const facts = runFacts(agentKey, run, context);
  const trace = timeline(agentKey, step, run, context);
  const status = step?.status ?? "pending";
  const warnings = run?.warnings ?? [];

  return (
    <div className="u-modal" role="dialog" aria-label={`Journal d'exécution de l'agent ${agent.name}`} onClick={onClose}>
      <div className="u-modal-body u-reasoning-modal-body" onClick={(event) => event.stopPropagation()}>
        <header className="u-reasoning-head">
          <div className="u-reasoning-title-group">
            <span className="u-reasoning-icon">{agent.icon}</span>
            <div>
              <h3>{agent.name} — journal d'exécution</h3>
              <p className="u-reasoning-engine">
                ⚙️ {dossier.engine ?? agent.kind} · <strong>{STATUS_WORDS[status] ?? status}</strong>
              </p>
            </div>
          </div>
          <button type="button" className="u-close-btn" onClick={onClose}>Fermer ✕</button>
        </header>

        <div className="u-reasoning-content">
          <section className="u-guardrail-card">
            <div className="u-guardrail-header">
              <span className="u-shield-icon">🔒</span>
              <div>
                <strong>Garde-fou : {dossier.guardrailTitle ?? agent.guardrail}</strong>
                <p>{dossier.guardrailDesc ?? agent.guardrail}</p>
              </div>
            </div>
          </section>

          {status === "pending" ? (
            <p className="u-empty">
              Cet agent n'a pas encore tourné sur ce dossier : il n'y a donc aucun résultat à afficher.
            </p>
          ) : (
            <>
              {step?.message && (
                <section className="u-reasoning-output">
                  <span className="u-eyebrow">Ce que l'agent a rapporté</span>
                  <div className="u-output-box">
                    <span className="u-output-badge">{STATUS_WORDS[status] ?? status}</span>
                    <p>{step.message}</p>
                  </div>
                </section>
              )}

              {facts.length > 0 && (
                <section className="u-run-facts">
                  <span className="u-eyebrow">Relevé d'exécution</span>
                  <dl className="u-run-facts-grid">
                    {facts.map(([label, value]) => (
                      <div key={label} className="u-run-fact">
                        <dt>{label}</dt>
                        <dd>{value}</dd>
                      </div>
                    ))}
                  </dl>
                  <p className="u-run-facts-note">Valeurs lues dans le run enregistré en base, pas écrites dans cette page.</p>
                </section>
              )}

              {trace.length > 0 && (
                <section className="u-thought-trace-section">
                  <div className="u-thought-trace-header">
                    <span className="u-eyebrow">Déroulé réel de l'étape</span>
                    {run?.model && <span className="u-trace-badge">{run.model}</span>}
                  </div>
                  <ol className="u-thought-timeline">
                    {trace.map((entry, index) => (
                      <li key={index} className={`u-thought-item type-${entry.type}`}>
                        <span className="u-thought-time">{entry.time}</span>
                        <div className="u-thought-bubble">
                          <span className="u-thought-bullet" />
                          <p>{entry.text}</p>
                        </div>
                      </li>
                    ))}
                  </ol>
                </section>
              )}

              {warnings.length > 0 && (
                <section className="u-reasoning-output">
                  <span className="u-eyebrow">Avertissements remontés par l'agent</span>
                  <ul className="u-run-warnings">
                    {warnings.map((warning, index) => <li key={index}>{warning}</li>)}
                  </ul>
                </section>
              )}

              <p className="u-run-produces">
                <strong>Ce que cette étape produit :</strong> {dossier.produces ?? agent.role}
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
