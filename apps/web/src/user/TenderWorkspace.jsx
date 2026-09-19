import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ProposalPanel } from "../ProposalPanel.jsx";
import { AgentFlow } from "./AgentFlow.jsx";
import { DecisionView } from "./DecisionView.jsx";
import { RequirementsView } from "./RequirementsView.jsx";
import { CitationText, citationRegions } from "../citation.jsx";
import { requestJson } from "./api.js";
import { DECISION_LABELS, decisionSentence, summarizeQualification } from "./summary.js";

const ACTIVE = ["queued", "running"];

/**
 * The cited passage, highlighted the same way whatever the page is made of: boxed on the
 * scan when the page was read by OCR (it carries one polygon per line), highlighted inside
 * the extracted text when the page has a text layer (no image, no line positions). The PDF
 * itself stays alongside for context — browsers ignore a `search=` anchor, so the highlight
 * can never come from the viewer.
 */
function PdfViewer({ tender, target, page, onClose }) {
  const scanRef = useRef(null);

  // The scan is taller than the pane: bring the first boxed line into view once the image
  // is laid out, so the highlight is visible without hunting for it.
  const scrollToHighlight = useCallback(() => {
    const stage = scanRef.current;
    const first = stage?.querySelector(".u-scan-highlight");
    if (!stage || !first) return;
    const offset = first.offsetTop - stage.clientHeight / 3;
    stage.scrollTo({ top: Math.max(0, offset), behavior: "smooth" });
  }, []);

  if (!target) return null;
  const citation = target.sourceExcerpt ?? "";
  const regions = page?.pageImagePath ? citationRegions(page.textRegions, citation) : [];
  const scanned = Boolean(page?.pageImagePath);

  return (
    <div className="u-modal" role="dialog" aria-label={`Page ${target.sourcePage} de l'avis`} onClick={onClose}>
      <div className="u-modal-body u-source-modal" onClick={(event) => event.stopPropagation()}>
        <header>
          <div>
            <strong>{tender.sourceFileName} — page {target.sourcePage}</strong>
            {citation && <p>Passage cité : « {citation} »</p>}
          </div>
          <button type="button" onClick={onClose}>Fermer</button>
        </header>

        <div className="u-source-split">
          <section className="u-source-text">
            <div className="u-source-pane-head">
              <span className="u-eyebrow">Texte de la page {target.sourcePage}</span>
              <span className={`u-source-method method-${page?.extractionMethod ?? "text"}`}>
                {page?.extractionMethod === "ocr" ? "Lue par OCR" : page?.extractionMethod === "unreadable" ? "Illisible" : "Couche texte"}
              </span>
            </div>
            <div className="u-source-text-body">
              {page
                ? <CitationText text={page.text} citation={citation} />
                : "Texte de la page non disponible."}
            </div>
          </section>

          <section className="u-source-doc">
            <div className="u-source-pane-head">
              <span className="u-eyebrow">{scanned ? "Scan de la page" : "Document d'origine"}</span>
            </div>
            {scanned ? (
              <div className="u-scan-stage" ref={scanRef}>
                <img
                  src={`/api/tenders/${tender.id}/pages/${target.sourcePage}/image`}
                  alt={`Scan de la page ${target.sourcePage}`}
                  onLoad={scrollToHighlight}
                />
                {regions.map((region, index) => {
                  const xs = region.polygon.map((point) => point[0]);
                  const ys = region.polygon.map((point) => point[1]);
                  const left = (Math.min(...xs) / region.imageWidth) * 100;
                  const top = (Math.min(...ys) / region.imageHeight) * 100;
                  const width = ((Math.max(...xs) - Math.min(...xs)) / region.imageWidth) * 100;
                  const height = ((Math.max(...ys) - Math.min(...ys)) / region.imageHeight) * 100;
                  return (
                    <span
                      key={index}
                      className="u-scan-highlight"
                      style={{ left: `${left}%`, top: `${top}%`, width: `${width}%`, height: `${height}%` }}
                    />
                  );
                })}
              </div>
            ) : (
              <iframe
                key={`${target.sourcePage}-${citation}`}
                title="Avis d'appel d'offres"
                src={`/api/tenders/${tender.id}/file#page=${target.sourcePage}&view=FitH`}
              />
            )}
          </section>
        </div>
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
  // Kept whole: opening a source needs the page text (and the OCR line boxes when the page
  // is a scan) to highlight the quoted passage.
  const [pages, setPages] = useState([]);
  // The real run of each agent, so the cards and the execution journals never show a number
  // that is not stored in database.
  const [agentRuns, setAgentRuns] = useState({});
  const [tab, setTab] = useState("decision");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [pageTarget, setPageTarget] = useState(null);
  const [showAgents, setShowAgents] = useState(false);

  const load = useCallback(async () => {
    try {
      const [pipelineState, analysis, qualified, pageData, proposal, compliance] = await Promise.all([
        requestJson(`/api/tenders/${tender.id}/pipeline`),
        requestJson(`/api/tenders/${tender.id}/analysis`).catch(() => ({ requirements: [] })),
        requestJson(`/api/tenders/${tender.id}/qualification`).catch(() => ({ qualification: null })),
        requestJson(`/api/tenders/${tender.id}/pages`).catch(() => ({ pages: [] })),
        requestJson(`/api/tenders/${tender.id}/proposal`).catch(() => ({ run: null })),
        requestJson(`/api/tenders/${tender.id}/compliance`).catch(() => ({ run: null })),
      ]);
      if (pipelineState.tenderId !== tender.id) return;
      setPipeline(pipelineState);
      setRequirements(analysis.requirements ?? []);
      setQualification(qualified.qualification ?? null);
      setInsights(qualified.insights ?? null);
      setPages(pageData.pages ?? []);
      setAgentRuns({
        extract: analysis.run ?? null,
        qualify: qualified.run ?? null,
        write: proposal.run ?? null,
        compliance: compliance.run ?? null,
      });
    } catch (loadError) {
      setError(loadError.message);
    }
  }, [tender.id]);

  useEffect(() => {
    setPipeline(null);
    setRequirements([]);
    setQualification(null);
    setInsights(null);
    setPages([]);
    setAgentRuns({});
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

  const unreadablePages = useMemo(
    () => pages.filter((page) => page.extractionMethod === "unreadable").map((page) => page.pageNumber),
    [pages],
  );
  const targetPage = useMemo(
    () => (pageTarget ? pages.find((page) => page.pageNumber === pageTarget.sourcePage) ?? null : null),
    [pages, pageTarget],
  );
  const summary = useMemo(() => summarizeQualification(qualification, requirements), [qualification, requirements]);
  const question = run?.status === "waiting_human" ? run.pendingQuestion : null;
  const permanentFailure = run?.status === "failed" && !run.interrupted && run.steps.some((step) => step.status === "failed" && step.permanent);
  const finished = run && ["completed", "stopped"].includes(run.status);
  const agentsVisible = !finished || showAgents;
  const stepsDone = (run?.steps ?? []).filter((step) => ["done", "skipped"].includes(step.status)).length;

  // Step 1 of the stepper: the real state of the document, never assumed to be complete.
  const ingestion = useMemo(() => {
    if (tender.status === "failed") return { state: "is-pending", icon: "⚠️", detail: "Document non exploitable" };
    if (["uploaded", "queued", "processing"].includes(tender.status)) {
      return { state: "is-active", icon: "⚡", detail: "Lecture du PDF en cours…" };
    }
    const pages = tender.pageCount ? `${tender.pageCount} page(s) lue(s)` : "Document lu";
    return {
      state: "is-complete",
      icon: unreadablePages.length ? "⚠️" : "✓",
      detail: unreadablePages.length ? `${pages} · ${unreadablePages.length} illisible(s)` : pages,
    };
  }, [tender.status, tender.pageCount, unreadablePages]);

  const agentContext = useMemo(
    () => ({ pageCount: tender.pageCount, unreadablePages }),
    [tender.pageCount, unreadablePages],
  );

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

      {/* Where the file stands, read from the tender, the run and the qualification. */}
      <nav className="u-workspace-stepper" aria-label="Progression du dossier">
        <div className={`u-stepper-step ${ingestion.state}`}>
          <span className="u-step-indicator">{ingestion.icon}</span>
          <div className="u-step-details">
            <strong>1. Lecture du document</strong>
            <span>{ingestion.detail}</span>
          </div>
        </div>
        <span className={`u-stepper-line ${run ? "is-active" : ""}`} aria-hidden="true" />
        <div className={`u-stepper-step ${active ? "is-active" : stepsDone > 0 ? "is-complete" : "is-pending"}`}>
          <span className="u-step-indicator">{active ? "⚡" : stepsDone > 0 ? "✓" : "2"}</span>
          <div className="u-step-details">
            <strong>2. Analyse par les agents</strong>
            <span>
              {active
                ? "Agents en cours d'exécution…"
                : run
                  ? `${stepsDone} étape(s) sur ${run.steps.length} terminée(s)`
                  : "Prêt à lancer"}
            </span>
          </div>
        </div>
        <span className={`u-stepper-line ${qualification ? "is-active" : ""}`} aria-hidden="true" />
        <div className={`u-stepper-step ${qualification ? "is-complete" : "is-pending"}`}>
          <span className="u-step-indicator">{qualification ? "🎯" : "3"}</span>
          <div className="u-step-details">
            <strong>3. Décision & mémoire</strong>
            <span>
              {qualification
                ? `Décision ${DECISION_LABELS[qualification.decision] ?? qualification.decision}`
                : "Après la qualification"}
            </span>
          </div>
        </div>
      </nav>

      {/* The answer the user came for, kept in sight whatever tab is open. */}
      {qualification && summary && (
        <section className={`u-headline-decision is-${qualification.decision}`}>
          <div className="u-headline-verdict">
            <span className="u-eyebrow">Décision</span>
            <strong>{DECISION_LABELS[qualification.decision] ?? qualification.decision}</strong>
          </div>
          <div className="u-headline-body">
            <p>{decisionSentence(qualification.decision)}</p>
            <div className="u-headline-facts">
              {summary.blockers.length > 0 && (
                <span className="u-headline-chip is-danger">
                  {summary.blockers.length} point(s) bloquant(s)
                </span>
              )}
              <span className="u-headline-chip">Éligibilité {Math.round(qualification.score)}/100</span>
              <span className="u-headline-chip">
                Préparation {Math.round(qualification.readinessScore ?? qualification.score)}/100
              </span>
              {summary.actions.length > 0 && (
                <span className="u-headline-chip">{summary.actions.length} action(s) avant dépôt</span>
              )}
            </div>
          </div>
          {tab !== "decision" && (
            <button type="button" className="u-headline-link" onClick={() => setTab("decision")}>
              Voir le détail →
            </button>
          )}
        </section>
      )}

      {finished && (
        <button type="button" className="u-toggle-agents" onClick={() => setShowAgents((value) => !value)}>
          {showAgents ? "Masquer le travail des agents" : "Voir comment les agents ont travaillé"}
        </button>
      )}
      {agentsVisible && <AgentFlow run={run} runs={agentRuns} context={agentContext} />}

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

      <PdfViewer tender={tender} target={pageTarget} page={targetPage} onClose={() => setPageTarget(null)} />
    </div>
  );
}
