import React from "react";

/** The agents in execution order, with what each one does and the guardrail it enforces. */
const AGENTS = [
  {
    key: "ingest",
    name: "Lecture",
    kind: "Outil",
    icon: "📄",
    role: "Lit chaque page du PDF, avec OCR pour les scans.",
    guardrail: "Pages illisibles signalées, jamais devinées",
  },
  {
    key: "extract",
    name: "Extractor",
    kind: "Agent",
    icon: "🔎",
    role: "Transforme l'avis en exigences typées : éliminatoire, obligatoire, optionnelle.",
    guardrail: "Chaque exigence citée mot pour mot avec sa page",
  },
  {
    key: "qualify",
    name: "Qualifier",
    kind: "Agent",
    icon: "⚖️",
    role: "Confronte les exigences au profil de l'entreprise et décide Go / No-Go.",
    guardrail: "Règles vérifiées par le code, chaque constat sourcé",
  },
  {
    key: "decision",
    name: "Décision",
    kind: "Humain",
    icon: "👤",
    role: "Si la décision n'est pas Go, l'Orchestrator vous demande de trancher.",
    guardrail: "L'humain garde la main",
  },
  {
    key: "write",
    name: "Writer",
    kind: "Agent",
    icon: "✍️",
    role: "Rédige le mémoire section par section à partir des références et CV réels.",
    guardrail: "Aucun fait sans source ; les manques restent « à compléter »",
  },
  {
    key: "compliance",
    name: "Compliance",
    kind: "Agent",
    icon: "🛡️",
    role: "Relit le mémoire, fait corriger le Writer, et bloque la validation si une pièce manque.",
    guardrail: "Refuse de valider tant qu'un point bloquant reste ouvert",
  },
];

const STATE_LABELS = {
  pending: "En attente",
  running: "En cours",
  done: "Terminé",
  skipped: "Déjà à jour",
  waiting: "Votre décision",
  failed: "Échec",
};

function orchestratorSentence(run) {
  if (!run) return "Prêt : un clic sur « Analyser » lance tous les agents dans l'ordre.";
  const current = run.steps.find((step) => ["running", "waiting", "failed"].includes(step.status));
  const agent = AGENTS.find((item) => item.key === current?.key);
  if (run.status === "waiting_human") return "Escalade à l'humain : la décision n'est pas Go, l'analyse attend votre choix.";
  if (run.status === "failed") return `Arrêt sur « ${agent?.name ?? "une étape"} » : ${run.errorMessage ?? "voir le message ci-dessous."}`;
  if (run.status === "stopped") return "Analyse arrêtée à votre demande après la décision Go / No-Go.";
  if (run.status === "completed") return "Toutes les étapes sont terminées : le mémoire est prêt pour votre revue.";
  if (current && current.attempts > 1) return `Relance automatique de « ${agent?.name} » (tentative ${current.attempts}) après un échec.`;
  if (current && agent) return `L'Orchestrator a confié le travail à « ${agent.name} » : ${agent.role.charAt(0).toLowerCase()}${agent.role.slice(1)}`;
  return "L'Orchestrator planifie les étapes…";
}

function repairCount(message) {
  const found = message?.match(/(\d+) correction\(s\) automatique\(s\)/);
  return found ? Number(found[1]) : 0;
}

/**
 * Shows the agent team at work: the Orchestrator plans and supervises, each agent reports
 * its state and what it found, and the Writer ⇄ Compliance repair loop is made visible.
 */
export function AgentFlow({ run, compact = false }) {
  const steps = new Map((run?.steps ?? []).map((step) => [step.key, step]));
  const repairs = repairCount(steps.get("compliance")?.message);
  return (
    <section className={`u-flow ${compact ? "u-flow-compact" : ""}`} aria-label="Travail des agents">
      <div className={`u-orchestrator ${run && ["queued", "running"].includes(run.status) ? "is-active" : ""}`}>
        <div className="u-orchestrator-title">
          <span className="u-orchestrator-icon">🧭</span>
          <div>
            <strong>Orchestrator</strong>
            <span>Planifie · relance les agents en échec · escalade à l'humain</span>
          </div>
        </div>
        <p className="u-orchestrator-now">{orchestratorSentence(run)}</p>
      </div>

      <ol className="u-agents">
        {AGENTS.map((agent, index) => {
          const step = steps.get(agent.key);
          const state = step?.status ?? "pending";
          const previous = index > 0 ? steps.get(AGENTS[index - 1].key)?.status : null;
          const flowing = state === "running" && ["done", "skipped"].includes(previous);
          return (
            <li key={agent.key} className={`u-agent state-${state} kind-${agent.kind.toLowerCase()}`}>
              {index > 0 && <span className={`u-link ${["done", "skipped"].includes(previous) ? "is-passed" : ""} ${flowing ? "is-flowing" : ""}`} aria-hidden="true" />}
              <div className="u-agent-card">
                <div className="u-agent-head">
                  <span className="u-agent-icon" aria-hidden="true">{agent.icon}</span>
                  <div>
                    <strong>{agent.name}</strong>
                    <span className="u-agent-kind">{agent.kind}</span>
                  </div>
                  <span className={`u-state state-${state}`}>
                    {STATE_LABELS[state] ?? state}
                    {step?.attempts > 1 && state !== "done" ? ` · essai ${step.attempts}` : ""}
                  </span>
                </div>
                {!compact && <p className="u-agent-role">{agent.role}</p>}
                {step?.message && <p className="u-agent-result">{step.message}</p>}
                {!compact && <p className="u-agent-guard">🔒 {agent.guardrail}</p>}
                {agent.key === "compliance" && repairs > 0 && (
                  <p className="u-repair-loop">↺ {repairs} correction(s) renvoyée(s) au Writer puis revérifiée(s)</p>
                )}
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
