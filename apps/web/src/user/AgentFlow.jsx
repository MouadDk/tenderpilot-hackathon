import React, { useState } from "react";
import { AgentReasoningModal } from "./AgentReasoningModal.jsx";

/** The agents in execution order, with what each one does and the guardrail it enforces. */
export const AGENTS = [
  {
    key: "ingest",
    name: "Lecture",
    kind: "Outil",
    icon: "📄",
    role: "Lit chaque page du PDF, avec OCR pour les scans.",
    guardrail: "Pages illisibles signalées, jamais devinées",
    thinking: "Lecture page par page, OCR sur les scans…",
  },
  {
    key: "extract",
    name: "Extractor",
    kind: "Agent",
    icon: "🔎",
    role: "Transforme l'avis en exigences typées : éliminatoire, obligatoire, optionnelle.",
    guardrail: "Chaque exigence citée mot pour mot avec sa page",
    thinking: "Extraction des exigences et vérification de chaque citation…",
  },
  {
    key: "qualify",
    name: "Qualifier",
    kind: "Agent",
    icon: "⚖️",
    role: "Confronte les exigences au profil de l'entreprise et décide Go / No-Go.",
    guardrail: "Règles vérifiées par le code, chaque constat sourcé",
    thinking: "Confrontation aux attestations, bilans et certifications de l'entreprise…",
  },
  {
    key: "decision",
    name: "Décision",
    kind: "Humain",
    icon: "👤",
    role: "Si la décision n'est pas Go, l'Orchestrator vous demande de trancher.",
    guardrail: "L'humain garde la main",
    thinking: "Attente de votre décision pour orienter la suite…",
  },
  {
    key: "write",
    name: "Writer",
    kind: "Agent",
    icon: "✍️",
    role: "Rédige le mémoire section par section à partir des références et CV réels.",
    guardrail: "Aucun fait sans source ; les manques restent « à compléter »",
    thinking: "Rédaction section par section à partir des preuves internes…",
  },
  {
    key: "compliance",
    name: "Compliance",
    kind: "Agent",
    icon: "🛡️",
    role: "Relit le mémoire, fait corriger le Writer, et bloque la validation si une pièce manque.",
    guardrail: "Refuse de valider tant qu'un point bloquant reste ouvert",
    thinking: "Relecture de conformité et boucle de correction avec le Writer…",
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
  if (run.status === "completed") return "Toutes les étapes sont terminées : le mémoire technique est prêt et relu.";
  if (current && current.attempts > 1) return `Relance automatique de « ${agent?.name} » (tentative ${current.attempts}) après un échec.`;
  if (current && agent) return `L'Orchestrator a confié le travail à « ${agent.name} » : ${agent.role.charAt(0).toLowerCase()}${agent.role.slice(1)}`;
  return "L'Orchestrator planifie les étapes…";
}

/**
 * Badges are read from the agent runs stored in database, never invented: when a counter is
 * absent, no badge is shown. A number on this screen can always be traced to a run.
 */
function getAgentBadges(key, step, runs, context) {
  if (!step || !["done", "skipped"].includes(step.status)) return [];
  const badges = [];
  const message = step.message || "";

  if (key === "ingest") {
    if (context?.pageCount) badges.push({ label: `${context.pageCount} pages lues`, tone: "cyan" });
    const ocr = message.match(/dont\s+(\d+)\s+par\s+OCR/i);
    if (ocr && Number(ocr[1]) > 0) badges.push({ label: `${ocr[1]} par OCR`, tone: "indigo" });
    const unreadable = context?.unreadablePages?.length ?? 0;
    if (unreadable > 0) badges.push({ label: `${unreadable} page(s) illisible(s)`, tone: "warning" });
  }

  if (key === "extract") {
    const run = runs?.extract;
    if (run?.requirementsAccepted !== undefined) {
      badges.push({ label: `${run.requirementsAccepted} exigences citées`, tone: "cyan" });
      const rejected = (run.requirementsTotal ?? run.requirementsAccepted) - run.requirementsAccepted;
      badges.push(rejected > 0
        ? { label: `${rejected} rejetée(s) : citation introuvable`, tone: "danger" }
        : { label: "Citations vérifiées", tone: "success" });
    }
    const contradictions = message.match(/(\d+)\s+contradictions?/i);
    if (contradictions) badges.push({ label: `${contradictions[1]} contradictions`, tone: "warning" });
    else if (/aucune contradiction/i.test(message)) badges.push({ label: "0 contradiction", tone: "success" });
  }

  if (key === "qualify") {
    const decision = message.match(/Décision\s+(NO-GO|GO|À VÉRIFIER)/i);
    if (decision) {
      const label = decision[1].toUpperCase();
      badges.push({ label: `Décision ${label}`, tone: label === "GO" ? "success" : "danger" });
    }
    const blocked = message.match(/(\d+)\s+blocages?/i);
    if (blocked) badges.push({ label: `${blocked[1]} blocage(s)`, tone: "danger" });
    const run = runs?.qualify;
    if (run?.deterministicMatches !== undefined) badges.push({ label: `${run.deterministicMatches} vérifiées par le code`, tone: "indigo" });
    if (run?.semanticMatches !== undefined) badges.push({ label: `${run.semanticMatches} jugées sur preuves`, tone: "cyan" });
  }

  if (key === "decision") {
    if (/^GO/i.test(message)) badges.push({ label: "Rédaction autorisée", tone: "success" });
    else if (message) badges.push({ label: "Arbitrage humain", tone: "indigo" });
  }

  if (key === "write") {
    const run = runs?.write;
    if (run?.sectionsGenerated !== undefined && run?.sectionsTotal !== undefined) {
      badges.push({ label: `${run.sectionsGenerated}/${run.sectionsTotal} sections`, tone: "indigo" });
    }
    if (run?.sectionsProtected) badges.push({ label: `${run.sectionsProtected} protégée(s) par vous`, tone: "cyan" });
  }

  if (key === "compliance") {
    const run = runs?.compliance;
    if (run?.sectionsRepaired !== undefined && run.sectionsRepaired > 0) {
      badges.push({ label: `${run.sectionsRepaired} corrections auto ↺`, tone: "repair" });
    }
    if (run?.rounds) badges.push({ label: `${run.rounds} tour(s) de correction`, tone: "indigo" });
    if (run?.openBlocking !== undefined) {
      badges.push(run.openBlocking > 0
        ? { label: `${run.openBlocking} point(s) bloquant(s)`, tone: "danger" }
        : { label: "Aucun point bloquant", tone: "success" });
    }
  }

  return badges;
}

/**
 * Shows the agent team at work: the Orchestrator plans and supervises, each agent reports
 * its state, its measured results, and opens its own execution record.
 */
export function AgentFlow({ run, runs = {}, context = null, compact = false }) {
  const [inspectedKey, setInspectedKey] = useState(null);
  const steps = new Map((run?.steps ?? []).map((step) => [step.key, step]));

  const complianceRun = runs?.compliance ?? null;
  const repairs = complianceRun?.sectionsRepaired ?? 0;
  const rounds = complianceRun?.rounds ?? 0;
  const complianceDone = ["done", "skipped"].includes(steps.get("compliance")?.status);

  const inspectedAgent = AGENTS.find((agent) => agent.key === inspectedKey);
  const inspectedStep = inspectedKey ? steps.get(inspectedKey) ?? null : null;
  const inspectedRun = inspectedKey ? runs?.[inspectedKey] ?? null : null;

  return (
    <section className={`u-flow ${compact ? "u-flow-compact" : ""}`} aria-label="Travail des agents">
      <div className={`u-orchestrator ${run && ["queued", "running"].includes(run.status) ? "is-active" : ""}`}>
        <div className="u-orchestrator-title">
          <div className="u-orchestrator-icon-wrap">
            <span className="u-orchestrator-icon">🧭</span>
            {run && ["queued", "running"].includes(run.status) && <span className="u-live-indicator" />}
          </div>
          <div>
            <div className="u-orchestrator-name-row">
              <strong>Orchestrator</strong>
              <span className="u-langgraph-badge">LangGraph StateGraph</span>
            </div>
            <span>Planifie les étapes · relance les échecs · escalade à l'humain</span>
          </div>
        </div>
        <div className="u-orchestrator-stats">
          <span className="u-stat-chip">🤖 5 agents</span>
          <span className="u-stat-chip">🔒 1 garde-fou par agent</span>
          <span className="u-stat-chip">💾 Checkpoint Postgres</span>
        </div>
        <p className="u-orchestrator-now">{orchestratorSentence(run)}</p>
      </div>

      {/* Shown only when the Compliance agent really did command repairs. */}
      {complianceDone && repairs > 0 && (
        <div className="u-repair-loop-banner">
          <div className="u-repair-loop-icon">↺</div>
          <div className="u-repair-loop-text">
            <strong>Boucle de correction automatique (Compliance ⇄ Writer)</strong>
            <p>
              Compliance a fait réécrire <strong>{repairs} section(s)</strong> par le Writer
              {rounds > 0 ? ` en ${rounds} tour(s)` : ""}, sans intervention humaine.
            </p>
          </div>
          <button type="button" className="u-inspect-loop-btn" onClick={() => setInspectedKey("compliance")}>
            Voir le journal d'exécution →
          </button>
        </div>
      )}

      <ol className="u-agents">
        {AGENTS.map((agent, index) => {
          const step = steps.get(agent.key);
          const state = step?.status ?? "pending";
          const previous = index > 0 ? steps.get(AGENTS[index - 1].key)?.status : null;
          const flowing = state === "running" && ["done", "skipped"].includes(previous);
          const badges = getAgentBadges(agent.key, step, runs, context);

          return (
            <li key={agent.key} className={`u-agent state-${state} kind-${agent.kind.toLowerCase()}`}>
              {index > 0 && (
                <span
                  className={`u-link ${["done", "skipped"].includes(previous) ? "is-passed" : ""} ${flowing ? "is-flowing" : ""}`}
                  aria-hidden="true"
                />
              )}
              <div className="u-agent-card">
                <div className="u-agent-head">
                  <span className="u-agent-icon" aria-hidden="true">{agent.icon}</span>
                  <div className="u-agent-meta">
                    <strong>{agent.name}</strong>
                    <span className="u-agent-kind">{agent.kind}</span>
                  </div>
                  <span className={`u-state state-${state}`}>
                    {state === "running" && <span className="u-pulse-dot" />}
                    {STATE_LABELS[state] ?? state}
                    {step?.attempts > 1 && state !== "done" ? ` · essai ${step.attempts}` : ""}
                  </span>
                </div>

                {!compact && <p className="u-agent-role">{agent.role}</p>}

                {state === "running" && (
                  <div className="u-agent-thinking">
                    <span className="u-thinking-radar">🧠</span>
                    <p>{agent.thinking}</p>
                  </div>
                )}

                {badges.length > 0 && (
                  <div className="u-metric-badges">
                    {badges.map((badge, position) => (
                      <span key={position} className={`u-metric-pill tone-${badge.tone}`}>{badge.label}</span>
                    ))}
                  </div>
                )}

                {step?.message && <p className="u-agent-result">{step.message}</p>}

                {!compact && <p className="u-agent-guard">🔒 {agent.guardrail}</p>}

                <button
                  type="button"
                  className="u-inspect-agent-btn"
                  onClick={() => setInspectedKey(agent.key)}
                  title={`Journal d'exécution de ${agent.name}`}
                >
                  Journal d'exécution 🔍
                </button>
              </div>
            </li>
          );
        })}
      </ol>

      {inspectedKey && (
        <AgentReasoningModal
          agentKey={inspectedKey}
          agent={inspectedAgent}
          step={inspectedStep}
          run={inspectedRun}
          context={context}
          onClose={() => setInspectedKey(null)}
        />
      )}
    </section>
  );
}
