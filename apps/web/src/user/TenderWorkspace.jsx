import React, { useCallback, useEffect, useMemo, useState } from "react";
import { ProposalPanel } from "../ProposalPanel.jsx";
import { AgentFlow } from "./AgentFlow.jsx";
import { DecisionView } from "./DecisionView.jsx";
import { RequirementsView } from "./RequirementsView.jsx";
import { requestJson } from "./api.js";
import { summarizeQualification } from "./summary.js";

const ACTIVE = ["queued", "running"];

function PdfViewer({ tender, target, onClose }) {
  if (!target) return null;
  const search = target.sourceExcerpt ? `&search=${encodeURIComponent(target.sourceExcerpt.slice(0, 60))}` : "";
  return (
    <div className="u-modal" role="dialog" aria-label={`Page ${target.sourcePage} de l'avis`} onClick={onClose}>
      <div className="u-modal-body" onClick={(event) => event.stopPropagation()}>
        <header>
          <div>
            <strong>{tender.sourceFileName} — page {target.sourcePage}</strong>
            {target.sourceExcerpt && <p>Passage cité : « {target.sourceExcerpt} »</p>}
          </div>
          <button type="button" onClick={onClose}>Fermer</button>
        </header>
        <iframe
          key={`${target.sourcePage}-${target.sourceExcerpt}`}
          title="Avis d'appel d'offres"
          src={`/api/tenders/${tender.id}/file#page=${target.sourcePage}&view=FitH${search}`}
        />
      </div>
    </div>
  );
}

/** One tender: run the analysis, watch the agents, then read the decision and review the mémoire. */
export function TenderWorkspace({ tender, onChanged }) {
  const [pipeline, setPipeline] = useState(null);
  const [requirements, setRequirements] = useState([]);
  const [qualification, setQualification] = useState(null);
  const [insights, setInsights] = useState(null);
  const [unreadablePages, setUnreadablePages] = useState([]);
  const [tab, setTab] = useState("decision");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [pageTarget, setPageTarget] = useState(null);
  const [showAgents, setShowAgents] = useState(false);

  const load = useCallback(async () => {
    try {
      const [pipelineState, analysis, qualified, pages] = await Promise.all([
        requestJson(`/api/tenders/${tender.id}/pipeline`),
        requestJson(`/api/tenders/${tender.id}/analysis`).catch(() => ({ requirements: [] })),
        requestJson(`/api/tenders/${tender.id}/qualification`).catch(() => ({ qualification: null })),
        requestJson(`/api/tenders/${tender.id}/pages`).catch(() => ({ pages: [] })),
      ]);
      if (pipelineState.tenderId !== tender.id) return;
      setPipeline(pipelineState);
      setRequirements(analysis.requirements ?? []);
      setQualification(qualified.qualification ?? null);
      setInsights(qualified.insights ?? null);
      setUnreadablePages((pages.pages ?? []).filter((page) => page.extractionMethod === "unreadable").map((page) => page.pageNumber));
    } catch (loadError) {
      setError(loadError.message);
    }
  }, [tender.id]);

  useEffect(() => {
    setPipeline(null);
    setRequirements([]);
    setQualification(null);
    setInsights(null);
    setUnreadablePages([]);
    setError("");
    setTab("decision");
    load();
  }, [load]);

  const run = pipeline?.run ?? null;
  const active = ACTIVE.includes(run?.status);
  useEffect(() => {
    if (!active) return undefined;
    const timer = window.setInterval(load, 2500);
    return () => window.clearInterval(timer);
  }, [active, load]);
  useEffect(() => {
    if (run && !active && ["completed", "stopped"].includes(run.status)) onChanged?.();
  }, [run?.status]); // eslint-disable-line react-hooks/exhaustive-deps

  async function call(url, body = {}) {
    setBusy(true);
    setError("");
    try {
      await requestJson(url, { method: "POST", body: JSON.stringify(body) });
      await load();
      onChanged?.();
    } catch (callError) {
      setError(callError.message);
    } finally {
      setBusy(false);
    }
  }

  const summary = useMemo(() => summarizeQualification(qualification, requirements), [qualification, requirements]);
  const question = run?.status === "waiting_human" ? run.pendingQuestion : null;
  const permanentFailure = run?.status === "failed" && !run.interrupted && run.steps.some((step) => step.status === "failed" && step.permanent);
  const finished = run && ["completed", "stopped"].includes(run.status);
  const agentsVisible = !finished || showAgents;

  return (
    <div className="u-workspace">
      <header className="u-workspace-head">
        <div>
          <p className="u-eyebrow">Avis d'appel d'offres</p>
          <h2>{tender.sourceFileName.replace(/\.pdf$/i, "")}</h2>
          <button type="button" className="u-text-link" onClick={() => setPageTarget({ sourcePage: 1 })}>Ouvrir le PDF</button>
        </div>
        <div className="u-actions">
          {!run && (
            <button type="button" className="u-primary" disabled={busy} onClick={() => call(`/api/tenders/${tender.id}/pipeline`)}>
              Analyser l'appel d'offres
            </button>
          )}
          {run && !active && run.status !== "waiting_human" && (
            <button type="button" className="u-secondary" disabled={busy} onClick={() => call(`/api/tenders/${tender.id}/pipeline`, { fresh: true })}>
              Relancer l'analyse
            </button>
          )}
          {active && <span className="u-running">Analyse en cours…</span>}
        </div>
      </header>

      {finished && (
        <button type="button" className="u-toggle-agents" onClick={() => setShowAgents((value) => !value)}>
          {showAgents ? "Masquer le travail des agents" : "Voir comment les agents ont travaillé"}
        </button>
      )}
      {agentsVisible && <AgentFlow run={run} />}

      {question && (
        <section className="u-card u-question">
          <h3>{question.question}</h3>
          {question.blockers?.length > 0 && (
            <ul>{question.blockers.map((blocker) => <li key={blocker}>{blocker}</li>)}</ul>
          )}
          <div className="u-actions">
            <button type="button" className="u-primary" disabled={busy} onClick={() => call(`/api/pipeline-runs/${run.id}/answer`, { action: "continue" })}>
              Rédiger quand même le mémoire
            </button>
            <button type="button" className="u-secondary" disabled={busy} onClick={() => call(`/api/pipeline-runs/${run.id}/answer`, { action: "stop" })}>
              Arrêter ici
            </button>
          </div>
        </section>
      )}

      {run?.status === "failed" && (
        <section className="u-card u-failure">
          <h3>{permanentFailure ? "Ce document ne peut pas être analysé" : run.interrupted ? "Analyse interrompue" : "L'analyse s'est arrêtée"}</h3>
          <p>{run.errorMessage}</p>
          {permanentFailure
            ? <p>Aucune exigence n'a été inventée. Déposez une version lisible du document (PDF texte ou scan net).</p>
            : (
              <button type="button" className="u-primary" disabled={busy} onClick={() => call(`/api/pipeline-runs/${run.id}/retry`)}>
                Reprendre là où elle s'est arrêtée
              </button>
            )}
        </section>
      )}
      {run?.workerOffline && active && (
        <section className="u-card u-failure">
          <h3>Le moteur d'analyse est arrêté</h3>
          <p>L'analyse reprendra automatiquement à son redémarrage, sans refaire les étapes terminées.</p>
        </section>
      )}
      {error && <p className="u-error">{error}</p>}

      {unreadablePages.length > 0 && (
        <section className="u-card u-unreadable" role="status">
          <h3>⚠️ {unreadablePages.length} page(s) n'ont pas pu être lues : {unreadablePages.join(", ")}</h3>
          <p>
            Le reste du document a été analysé. Aucune exigence n'a été tirée de ces pages : vérifiez-les vous-même,
            ou déposez une version plus nette du document.
          </p>
          <div className="u-actions">
            {unreadablePages.map((pageNumber) => (
              <button key={pageNumber} type="button" className="u-page-link" onClick={() => setPageTarget({ sourcePage: pageNumber })}>
                Voir la page {pageNumber}
              </button>
            ))}
          </div>
        </section>
      )}

      {(requirements.length > 0 || qualification) && (
        <>
          <nav className="u-tabs" role="tablist">
            {[
              ["decision", "Décision"],
              ["requirements", `Exigences (${requirements.length})`],
              ["proposal", "Mémoire technique"],
            ].map(([key, label]) => (
              <button key={key} type="button" role="tab" aria-selected={tab === key} className={tab === key ? "is-active" : ""} onClick={() => setTab(key)}>
                {label}
              </button>
            ))}
          </nav>
          <div className="u-tab-body">
            {tab === "decision" && <DecisionView summary={summary} insights={insights} onOpenPage={setPageTarget} />}
            {tab === "requirements" && <RequirementsView requirements={requirements} onOpenPage={setPageTarget} />}
            {tab === "proposal" && (
              <div className="u-proposal">
                <ProposalPanel tenderId={tender.id} decision={qualification?.decision} requirements={requirements} onOpenPage={setPageTarget} />
              </div>
            )}
          </div>
        </>
      )}

      <PdfViewer tender={tender} target={pageTarget} onClose={() => setPageTarget(null)} />
    </div>
  );
}
