import React, { useCallback, useEffect, useState } from "react";

const STEP_ICONS = { pending: "○", running: "⏳", done: "✓", skipped: "↺", waiting: "?", failed: "✗" };
const STEP_STATUS = {
  pending: "en attente",
  running: "en cours",
  done: "terminé",
  skipped: "déjà à jour",
  waiting: "décision humaine",
  failed: "échec",
};

async function requestJson(url, options = {}) {
  const response = await fetch(url, { headers: { "Content-Type": "application/json" }, ...options });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.message || result.error || `Request failed (${response.status})`);
  return result;
}

/** The Orchestrator: one button that runs every agent, and a live timeline of the plan. */
export function PipelinePanel({ tenderId, disabled, onOpenProposal }) {
  const [state, setState] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const result = await requestJson(`/api/tenders/${tenderId}/pipeline`);
      // Never show a run that belongs to another tender (late answer after a switch).
      if (result.tenderId === tenderId) setState(result);
    } catch (loadError) {
      setError(loadError.message);
    }
  }, [tenderId]);

  useEffect(() => {
    setState(null);
    load();
  }, [load]);

  const run = state?.run;
  const active = ["queued", "running"].includes(run?.status);
  useEffect(() => {
    if (!active) return undefined;
    const timer = window.setInterval(load, 2000);
    return () => window.clearInterval(timer);
  }, [active, load]);

  async function call(url, body = {}) {
    setBusy(true);
    setError("");
    try {
      await requestJson(url, { method: "POST", body: JSON.stringify(body) });
      await load();
    } catch (callError) {
      setError(callError.message);
    } finally {
      setBusy(false);
    }
  }

  const question = run?.status === "waiting_human" ? run.pendingQuestion : null;
  // A broken or unreadable document fails the same way on every retry: say so instead.
  const permanentFailure = run?.status === "failed" && !run.interrupted && run.steps.some((step) => step.status === "failed" && step.permanent);
  return (
    <section className="pipeline-panel">
      <div className="pipeline-heading">
        <div>
          <p className="eyebrow">Orchestrator</p>
          <h3>Analyse complète de l'appel d'offres</h3>
        </div>
        <div className="section-actions">
          <button
            type="button"
            className="analyze-btn"
            disabled={disabled || busy || active || run?.status === "waiting_human"}
            onClick={() => call(`/api/tenders/${tenderId}/pipeline`)}
          >
            {active ? "Analyse en cours…" : run ? "Relancer l'analyse" : "Analyser l'appel d'offres"}
          </button>
          {run && !active && (
            <button
              type="button"
              className="pipeline-secondary"
              disabled={disabled || busy || run.status === "waiting_human"}
              title="Refait chaque étape, même si un résultat à jour existe (les sections modifiées par un humain restent protégées)."
              onClick={() => call(`/api/tenders/${tenderId}/pipeline`, { fresh: true })}
            >
              Tout recalculer
            </button>
          )}
        </div>
      </div>

      {active && run.workerOffline && (
        <div className="pipeline-error">
          <strong>Le worker est arrêté</strong>
          <p>
            L'analyse est en pause. Elle reprendra automatiquement dès le redémarrage du worker
            (<code>docker compose up -d worker</code>), sans refaire les étapes déjà terminées.
          </p>
        </div>
      )}

      {run ? (
        <ol className="pipeline-steps">
          {run.steps.map((step, index) => (
            <li key={step.key} className={`pipeline-step step-${step.status}`}>
              <span className="pipeline-icon">{STEP_ICONS[step.status] ?? "○"}</span>
              <div>
                <strong>{index + 1}. {step.label}</strong>
                <span className="pipeline-state">
                  {STEP_STATUS[step.status] ?? step.status}
                  {step.attempts > 1 ? ` · tentative ${step.attempts}` : ""}
                </span>
                {step.message && <p>{step.message}</p>}
              </div>
            </li>
          ))}
        </ol>
      ) : (
        <p className="pipeline-hint">
          Un clic lance les agents dans l'ordre : lecture du PDF, Extractor, Qualifier, décision Go / No-Go, Writer puis Compliance.
          L'analyse s'arrête pour vous demander votre avis si la décision n'est pas Go.
        </p>
      )}

      {question && (
        <div className="pipeline-question">
          <strong>{question.question}</strong>
          {question.blockers?.length > 0 && (
            <ul>{question.blockers.map((blocker) => <li key={blocker}>{blocker}</li>)}</ul>
          )}
          <div className="section-actions">
            <button type="button" className="primary" disabled={busy} onClick={() => call(`/api/pipeline-runs/${run.id}/answer`, { action: "continue" })}>
              Continuer quand même
            </button>
            <button type="button" disabled={busy} onClick={() => call(`/api/pipeline-runs/${run.id}/answer`, { action: "stop" })}>
              Arrêter l'analyse
            </button>
          </div>
        </div>
      )}

      {run?.status === "failed" && permanentFailure && (
        <div className="pipeline-error">
          <strong>Ce document ne peut pas être analysé</strong>
          <p>{run.errorMessage}</p>
          <p>Aucune exigence n'a été inventée. Téléversez une version lisible du document (PDF texte ou scan net).</p>
        </div>
      )}
      {run?.status === "failed" && !permanentFailure && (
        <div className="pipeline-error">
          <strong>{run.interrupted ? "Analyse interrompue" : "L'analyse s'est arrêtée après plusieurs tentatives"}</strong>
          <p>{run.errorMessage}</p>
          <button type="button" className="primary" disabled={busy} onClick={() => call(`/api/pipeline-runs/${run.id}/retry`)}>
            Reprendre à l'étape en échec
          </button>
        </div>
      )}
      {run?.status === "stopped" && <div className="qualification-note">Analyse arrêtée à votre demande après la décision Go / No-Go.</div>}
      {run?.status === "completed" && (
        <div className="pipeline-done">
          <span>Analyse terminée : le mémoire est prêt pour votre revue et la conformité a été vérifiée.</span>
          <button type="button" className="primary" onClick={onOpenProposal}>Ouvrir le mémoire technique</button>
        </div>
      )}
      {error && <p className="error-message">{error}</p>}
    </section>
  );
}
