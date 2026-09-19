import React, { useCallback, useEffect, useRef, useState } from "react";
import { ProposalPanel } from "./ProposalPanel.jsx";
import { PipelinePanel } from "./PipelinePanel.jsx";
import { ContradictionsCard, MarketComparisonCard } from "./user/InsightsView.jsx";

const MAX_UPLOAD_MB = 50;

function normalizeMatchText(value) {
  return String(value || "")
    .normalize("NFKC")
    .replace(/[’‘`]/g, "'")
    .replace(/\s+/g, " ")
    .trim()
    .toLocaleLowerCase("fr");
}

function CitationText({ text, citation }) {
  const markRef = useRef(null);
  useEffect(() => {
    markRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [citation]);
  if (!citation) return text || "No readable text found for this page.";
  const exactIndex = text.indexOf(citation);
  if (exactIndex < 0) return text;
  return (
    <>
      {text.slice(0, exactIndex)}
      <mark ref={markRef} className="citation-text-highlight">{citation}</mark>
      {text.slice(exactIndex + citation.length)}
    </>
  );
}

function citationRegions(regions, citation) {
  const needle = normalizeMatchText(citation);
  if (!needle) return [];
  return (regions ?? []).filter((region) => {
    const line = normalizeMatchText(region.text);
    if (line.length < 4) return false;
    if (needle.includes(line) || line.includes(needle)) return true;
    const words = line.split(" ").filter((word) => word.length > 2);
    const matching = words.filter((word) => needle.includes(word)).length;
    return words.length >= 3 && matching / words.length >= 0.7;
  });
}

export function App() {
  const [apiHealth, setApiHealth] = useState(null);
  const [tenders, setTenders] = useState([]);
  const [selectedTender, setSelectedTender] = useState(null);
  const [pages, setPages] = useState([]);
  const [file, setFile] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const [activePageNumber, setActivePageNumber] = useState(1);
  const [viewerMode, setViewerMode] = useState("pdf"); // "pdf" | "image"
  const [reviewMode, setReviewMode] = useState("pages"); // "pages" | "requirements"
  const [requirements, setRequirements] = useState([]);
  const [analysisRun, setAnalysisRun] = useState(null);
  const [analysisQueueStatus, setAnalysisQueueStatus] = useState(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [analysisError, setAnalysisError] = useState("");
  const [focusedCitation, setFocusedCitation] = useState(null);
  const [editingOcr, setEditingOcr] = useState(false);
  const [correctionText, setCorrectionText] = useState("");
  const [savingCorrection, setSavingCorrection] = useState(false);
  const [knowledgeStatus, setKnowledgeStatus] = useState(null);
  const [knowledgeQuery, setKnowledgeQuery] = useState("");
  const [knowledgeMatches, setKnowledgeMatches] = useState([]);
  const [knowledgeBusy, setKnowledgeBusy] = useState(false);
  const [qualification, setQualification] = useState(null);
  const [insights, setInsights] = useState(null);
  const [qualificationRun, setQualificationRun] = useState(null);
  const [qualificationQueueStatus, setQualificationQueueStatus] = useState(null);
  const [qualifying, setQualifying] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const [healthResponse, tendersResponse, knowledgeResponse] = await Promise.all([
        fetch("/api/health"),
        fetch("/api/tenders"),
        fetch("/api/company/knowledge/status"),
      ]);
      const health = await healthResponse.json();
      const tenderData = await tendersResponse.json();
      setApiHealth(health);
      setTenders(tenderData.tenders ?? []);
      if (knowledgeResponse.ok) setKnowledgeStatus(await knowledgeResponse.json());

      if (selectedTender) {
        const updated = (tenderData.tenders ?? []).find(
          (tender) => tender.id === selectedTender.id,
        );
        if (updated) setSelectedTender(updated);

        const analysisResponse = await fetch(`/api/tenders/${selectedTender.id}/analysis`);
        if (analysisResponse.ok) {
          const analysis = await analysisResponse.json();
          setRequirements(analysis.requirements ?? []);
          setAnalysisRun(analysis.run ?? null);
          setAnalysisQueueStatus(analysis.queueStatus ?? null);
        }
        const qualificationResponse = await fetch(`/api/tenders/${selectedTender.id}/qualification`);
        if (qualificationResponse.ok) {
          const result = await qualificationResponse.json();
          setQualification(result.qualification ?? null);
          setInsights(result.insights ?? null);
          setQualificationRun(result.run ?? null);
          setQualificationQueueStatus(result.queueStatus ?? null);
        }
      }
    } catch {
      setApiHealth({ status: "offline", services: {} });
    }
  }, [selectedTender?.id]);

  useEffect(() => {
    refresh();
    const timer = window.setInterval(refresh, 2000);
    return () => window.clearInterval(timer);
  }, [refresh]);

  useEffect(() => {
    if (!selectedTender) return;
    fetch(`/api/tenders/${selectedTender.id}/pages`)
      .then((response) => response.json())
      .then((data) => {
        const fetchedPages = data.pages ?? [];
        setPages(fetchedPages);
        if (fetchedPages.length > 0) {
          setActivePageNumber((prev) => {
            const exists = fetchedPages.some((p) => p.pageNumber === prev);
            return exists ? prev : fetchedPages[0].pageNumber;
          });
        }
      })
      .catch(() => setPages([]));
  }, [selectedTender?.id, selectedTender?.status]);

  async function uploadTender(event) {
    event.preventDefault();
    if (!file) return;
    const form = event.currentTarget;
    setError("");
    // Checked before sending: no need to upload 50 MB to learn it is too large.
    if (file.size > MAX_UPLOAD_MB * 1024 * 1024) {
      setError(`Le fichier fait ${Math.round(file.size / 1024 / 1024)} Mo : la taille maximale est de ${MAX_UPLOAD_MB} Mo. Compressez le PDF ou retirez les annexes inutiles.`);
      return;
    }
    if (!file.size) {
      setError("Le fichier PDF est vide.");
      return;
    }
    setUploading(true);

    try {
      const body = new FormData();
      body.append("file", file);
      const response = await fetch("/api/tenders", { method: "POST", body });
      // A proxy or network error may answer with HTML: never show a JSON parsing error.
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(result.message || (response.status === 413
          ? `Le fichier dépasse la taille maximale de ${MAX_UPLOAD_MB} Mo.`
          : `Le téléversement a échoué (erreur ${response.status}). Vérifiez que l'application est démarrée, puis réessayez.`));
      }
      setSelectedTender(result.tender);
      setActivePageNumber(1);
      setFile(null);
      form.reset();
      await refresh();
    } catch (uploadError) {
      setError(uploadError instanceof TypeError
        ? "Le serveur est injoignable : vérifiez que l'application est démarrée (docker compose up), puis réessayez."
        : uploadError.message);
    } finally {
      setUploading(false);
    }
  }

  async function analyzeTender() {
    if (!selectedTender) return;
    setAnalyzing(true);
    setAnalysisError("");
    setReviewMode("requirements");
    try {
      const response = await fetch(`/api/tenders/${selectedTender.id}/analyze`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || result.error || "Analysis could not start");
      setAnalysisQueueStatus("queued");
    } catch (analysisFailure) {
      setAnalysisError(analysisFailure.message);
    } finally {
      setAnalyzing(false);
    }
  }

  async function qualifySelectedTender() {
    if (!selectedTender || requirements.length === 0) return;
    setQualifying(true);
    setAnalysisError("");
    setReviewMode("qualification");
    try {
      const response = await fetch(`/api/tenders/${selectedTender.id}/qualify`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || result.error || "Qualification could not start");
      setQualificationQueueStatus(result.status || "queued");
    } catch (qualificationError) {
      setAnalysisError(qualificationError.message);
    } finally {
      setQualifying(false);
    }
  }

  async function saveOcrCorrection() {
    if (!selectedTender || !activePage || !correctionText.trim()) return;
    setSavingCorrection(true);
    setAnalysisError("");
    try {
      const response = await fetch(
        `/api/tenders/${selectedTender.id}/pages/${activePage.pageNumber}/text`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            text: correctionText,
            reason: "Correction humaine après vérification du PDF scanné",
          }),
        },
      );
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || result.error || "OCR correction failed");
      setPages((current) => current.map((page) =>
        page.pageNumber === result.page.pageNumber ? result.page : page,
      ));
      setRequirements([]);
      setAnalysisQueueStatus("queued");
      setEditingOcr(false);
      setFocusedCitation(null);
    } catch (correctionError) {
      setAnalysisError(correctionError.message);
    } finally {
      setSavingCorrection(false);
    }
  }

  async function indexKnowledge() {
    setKnowledgeBusy(true);
    setError("");
    try {
      const response = await fetch("/api/company/knowledge/index", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || result.error || "Knowledge indexing failed");
      setKnowledgeStatus(result);
    } catch (knowledgeError) {
      setError(knowledgeError.message);
    } finally {
      setKnowledgeBusy(false);
    }
  }

  async function searchKnowledge(event) {
    event.preventDefault();
    if (!knowledgeQuery.trim()) return;
    setKnowledgeBusy(true);
    setError("");
    try {
      const response = await fetch("/api/company/knowledge/search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query: knowledgeQuery, limit: 6 }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || result.error || "Knowledge search failed");
      setKnowledgeMatches(result.matches ?? []);
    } catch (knowledgeError) {
      setError(knowledgeError.message);
    } finally {
      setKnowledgeBusy(false);
    }
  }

  const serviceState = apiHealth?.services ?? {};
  const activePage = pages.find((p) => p.pageNumber === activePageNumber) || pages[0] || null;
  const hasPageImage = Boolean(activePage?.pageImagePath);
  const analysisStatus = analysisQueueStatus || analysisRun?.status || "not_started";
  const qualificationStatus = qualificationQueueStatus || qualificationRun?.status || "not_started";
  const evidenceByRequirement = new Map(
    (qualification?.evidenceMatches ?? []).map((item) => [item.requirementId, item]),
  );
  const activeCitation = focusedCitation?.sourcePage === activePageNumber
    ? focusedCitation.sourceExcerpt
    : null;
  const highlightedRegions = citationRegions(activePage?.textRegions, activeCitation);

  function handleSelectPage(pageNumber) {
    setActivePageNumber(pageNumber);
    setFocusedCitation(null);
    setEditingOcr(false);
  }

  function handlePrevPage() {
    if (activePageNumber > 1) {
      setActivePageNumber(activePageNumber - 1);
    }
  }

  function handleNextPage() {
    if (activePageNumber < pages.length) {
      setActivePageNumber(activePageNumber + 1);
    }
  }

  return (
    <div className="container">
      <header className="header">
        <div className="logo">
          <span>⚡</span> TenderPilot
        </div>
        <div className="badge">
          <span className={`status-indicator ${apiHealth?.status === "ok" ? "online" : "offline"}`}></span>
          <span>{apiHealth?.status === "ok" ? "System ready" : "System unavailable"}</span>
        </div>
      </header>

      <main>
        <section className="hero">
          <div>
            <p className="eyebrow">Traceable tender ingestion</p>
            <h1>Upload a tender and inspect every extracted page.</h1>
            <p className="subtitle">
              Original PDFs, hashes, processing status, and page-bounded text stay linked for reliable citations.
            </p>
          </div>
          <div className="service-grid">
            {[["API", serviceState.api], ["PostgreSQL", serviceState.postgres], ["Redis", serviceState.redis], ["OCR", serviceState.ocr]].map(([label, status]) => (
              <div className="service" key={label}>
                <span>{label}</span>
                <strong className={status === "ok" ? "good" : "bad"}>{status ?? "checking"}</strong>
              </div>
            ))}
          </div>
        </section>

        <section className="card upload-card">
          <div>
            <p className="eyebrow">New analysis</p>
            <h2>Upload a tender PDF</h2>
            <p className="muted">Maximum 50 MB. Text pages are processed now; scanned pages are marked for OCR.</p>
          </div>
          <form onSubmit={uploadTender} className="upload-form">
            <input
              type="file"
              accept="application/pdf,.pdf"
              onChange={(event) => setFile(event.target.files?.[0] ?? null)}
              required
            />
            <button type="submit" disabled={!file || uploading}>
              {uploading ? "Uploading…" : "Upload and extract"}
            </button>
          </form>
          {error && <p className="error-message">{error}</p>}
        </section>

        <section className="card knowledge-card">
          <div className="knowledge-heading">
            <div>
              <p className="eyebrow">Company RAG · Phase B1</p>
              <h2>Search verified company evidence</h2>
              <p className="muted">
                {knowledgeStatus?.totalChunks ?? 0} indexed chunks · 512-dimensional pgvector search
              </p>
            </div>
            <button type="button" onClick={indexKnowledge} disabled={knowledgeBusy}>
              {knowledgeBusy ? "Working…" : "Refresh knowledge index"}
            </button>
          </div>
          <form className="knowledge-search" onSubmit={searchKnowledge}>
            <input
              type="search"
              value={knowledgeQuery}
              onChange={(event) => setKnowledgeQuery(event.target.value)}
              placeholder="Example: Which CNSS certificate is valid?"
            />
            <button type="submit" disabled={knowledgeBusy || !knowledgeQuery.trim()}>Search evidence</button>
          </form>
          {knowledgeMatches.length > 0 && (
            <div className="knowledge-results">
              {knowledgeMatches.map((match) => (
                <article key={match.id}>
                  <div>
                    <span className="knowledge-source">{match.sourceType.replaceAll("_", " ")}</span>
                    <strong>{match.sourceTitle}</strong>
                    <span>{Math.round(match.similarity * 100)}% match</span>
                  </div>
                  <p>{match.content}</p>
                  <small>Source: {match.sourceId} · chunk {match.chunkIndex + 1}</small>
                </article>
              ))}
            </div>
          )}
        </section>

        <section className="workspace">
          <aside className="card tender-list">
            <div className="section-heading">
              <div>
                <p className="eyebrow">Documents</p>
                <h2>Uploaded tenders</h2>
              </div>
              <span className="count">{tenders.length}</span>
            </div>
            {tenders.length === 0 && <p className="empty">No tender uploaded yet.</p>}
            {tenders.map((tender) => (
              <button
                className={`tender-row ${selectedTender?.id === tender.id ? "selected" : ""}`}
                key={tender.id}
                onClick={() => {
                  setSelectedTender(tender);
                  setActivePageNumber(1);
                  setQualification(null);
                  setQualificationRun(null);
                  setQualificationQueueStatus(null);
                }}
              >
                <span className="file-name">{tender.sourceFileName}</span>
                <span className={`status status-${tender.status}`}>{tender.status}</span>
                <small>{tender.pageCount} pages · {Math.round(tender.fileSize / 1024)} KB</small>
              </button>
            ))}
          </aside>

          <div className="card review-panel">
            {!selectedTender ? (
              <div className="empty large">Select an uploaded tender to inspect its pages.</div>
            ) : (
              <>
                <div className="section-heading">
                  <div>
                    <p className="eyebrow">Interactive Page Inspection</p>
                    <h2>{selectedTender.sourceFileName}</h2>
                  </div>
                  <div className="header-actions">
                    <button
                      type="button"
                      className="analyze-btn"
                      onClick={analyzeTender}
                      disabled={analyzing || pages.length === 0 || ["queued", "running"].includes(analysisStatus)}
                    >
                      {analyzing || ["queued", "running"].includes(analysisStatus)
                        ? "AI analysis running…"
                        : requirements.length
                          ? "Run analysis again"
                          : "Extract requirements"}
                    </button>
                    <button
                      type="button"
                      className="qualify-btn"
                      onClick={qualifySelectedTender}
                      disabled={qualifying || requirements.length === 0 || ["queued", "running"].includes(qualificationStatus)}
                    >
                      {qualifying || ["queued", "running"].includes(qualificationStatus)
                        ? "Qualifier running…"
                        : qualification
                          ? "Run qualification again"
                          : "Run Go / No-Go"}
                    </button>
                    <span className="page-summary-badge">
                      {pages.length} pages processed ({pages.filter((p) => p.extractionMethod === "ocr").length} OCR)
                    </span>
                    <a
                      href={`/api/tenders/${selectedTender.id}/file`}
                      target="_blank"
                      rel="noreferrer"
                      className="external-link-btn"
                    >
                      Open PDF in new tab ↗
                    </a>
                  </div>
                </div>

                <PipelinePanel
                  key={selectedTender.id}
                  tenderId={selectedTender.id}
                  onOpenProposal={() => setReviewMode("proposal")}
                />

                {selectedTender.errorMessage && <p className="error-message">{selectedTender.errorMessage}</p>}
                {analysisError && <p className="error-message">{analysisError}</p>}

                {pages.length === 0 ? (
                  <p className="empty">Status: {selectedTender.status}. Waiting for extracted pages…</p>
                ) : (
                  <>
                    <div className="review-tabs">
                      <button
                        type="button"
                        className={reviewMode === "pages" ? "active" : ""}
                        onClick={() => setReviewMode("pages")}
                      >
                        Page inspection
                      </button>
                      <button
                        type="button"
                        className={reviewMode === "requirements" ? "active" : ""}
                        onClick={() => setReviewMode("requirements")}
                      >
                        Requirements ({requirements.length})
                      </button>
                      <button
                        type="button"
                        className={reviewMode === "qualification" ? "active" : ""}
                        onClick={() => setReviewMode("qualification")}
                        disabled={requirements.length === 0}
                      >
                        Go / No-Go
                      </button>
                      <button
                        type="button"
                        className={reviewMode === "proposal" ? "active" : ""}
                        onClick={() => setReviewMode("proposal")}
                        disabled={!qualification}
                      >
                        Mémoire technique
                      </button>
                      <span className={`analysis-status analysis-status-${analysisStatus}`}>
                        Extractor: {analysisStatus.replaceAll("_", " ")}
                      </span>
                    </div>

                    {reviewMode === "proposal" ? (
                      <ProposalPanel
                        tenderId={selectedTender.id}
                        decision={qualification?.decision}
                        requirements={requirements}
                        onOpenPage={(requirement) => {
                          const targetPage = pages.find((page) => page.pageNumber === requirement.sourcePage);
                          setActivePageNumber(requirement.sourcePage);
                          setFocusedCitation(requirement);
                          setViewerMode(targetPage?.pageImagePath ? "image" : "pdf");
                          setReviewMode("pages");
                        }}
                      />
                    ) : reviewMode === "qualification" ? (
                      <div className="qualification-panel">
                        {["queued", "running"].includes(qualificationStatus) ? (
                          <div className="empty large">GPT-5.5 and the deterministic rules are checking company evidence…</div>
                        ) : qualificationRun?.status === "failed" ? (
                          <div className="error-message">Qualification failed: {qualificationRun.errorMessage}</div>
                        ) : !qualification ? (
                          <div className="empty large">Run Go / No-Go to compare every requirement with verified company evidence.</div>
                        ) : (
                          <>
                            <div className={`decision-banner decision-${qualification.decision}`}>
                              <div>
                                <span className="decision-label">QUALIFIER DECISION</span>
                                <h3>{qualification.decision.replace("_", " ").toUpperCase()}</h3>
                                <p>{qualification.summary}</p>
                              </div>
                              <div className="decision-metrics">
                                <div className="decision-score">
                                  <strong>{Math.round(qualification.score)}</strong>
                                  <span>eligibility / 100</span>
                                </div>
                                <div className="decision-score readiness-score">
                                  <strong>{Math.round(qualification.readinessScore ?? qualification.score)}</strong>
                                  <span>readiness / 100</span>
                                </div>
                              </div>
                            </div>
                            {qualificationRun && (
                              <div className="analysis-summary">
                                <span><strong>{qualificationRun.deterministicMatches}</strong> deterministic checks</span>
                                <span><strong>{qualificationRun.semanticMatches}</strong> GPT-5.5 judgements</span>
                                <span><strong>{qualification.actionItems?.length ?? 0}</strong> actions before submission</span>
                                <span>{qualificationRun.model} · {qualificationRun.promptVersion}</span>
                              </div>
                            )}
                            {qualification.assumptions?.map((item) => <div className="qualification-note" key={item}>{item}</div>)}
                            <ContradictionsCard
                              contradictions={insights?.contradictions}
                              meta={insights?.contradictionsMeta}
                              onOpenPage={(target) => {
                                const targetPage = pages.find((page) => page.pageNumber === target.sourcePage);
                                setActivePageNumber(target.sourcePage);
                                setFocusedCitation(target);
                                setViewerMode(targetPage?.pageImagePath ? "image" : "pdf");
                                setReviewMode("pages");
                              }}
                            />
                            <MarketComparisonCard comparison={insights?.marketComparison} />
                            <div className="compliance-list">
                              {[...requirements]
                                .sort((a, b) => {
                                  const rank = { not_satisfied: 0, needs_review: 1, unknown: 2, satisfied: 3 };
                                  return (rank[evidenceByRequirement.get(a.id)?.status] ?? 4) - (rank[evidenceByRequirement.get(b.id)?.status] ?? 4);
                                })
                                .map((requirement) => {
                                  const evidence = evidenceByRequirement.get(requirement.id);
                                  return (
                                    <article className={`compliance-item compliance-${evidence?.status || "unknown"}`} key={requirement.id}>
                                      <div className="compliance-item-heading">
                                        <span className={`evidence-status evidence-${evidence?.status || "unknown"}`}>
                                          {(evidence?.status || "unknown").replace("_", " ")}
                                        </span>
                                        <span className={`severity severity-${requirement.severity}`}>{requirement.severity}</span>
                                        {evidence?.requirementNature && (
                                          <span className={`requirement-nature nature-${evidence.requirementNature}`}>
                                            {evidence.requirementNature.replaceAll("_", " ")}
                                          </span>
                                        )}
                                        {evidence?.actionRequired && <span className="action-required">action required</span>}
                                        <button
                                          type="button"
                                          className="page-source-btn"
                                          onClick={() => {
                                            const targetPage = pages.find((page) => page.pageNumber === requirement.sourcePage);
                                            setActivePageNumber(requirement.sourcePage);
                                            setFocusedCitation(requirement);
                                            setViewerMode(targetPage?.pageImagePath ? "image" : "pdf");
                                            setReviewMode("pages");
                                          }}
                                        >
                                          Tender page {requirement.sourcePage} →
                                        </button>
                                      </div>
                                      <h4>{requirement.statement}</h4>
                                      <p>{evidence?.reason || "No evaluation was produced."}</p>
                                      {evidence?.sources?.length > 0 && (
                                        <div className="evidence-sources">
                                          {evidence.sources.map((item) => (
                                            <span key={`${item.kind}-${item.id}`}>{item.label} · {item.id}</span>
                                          ))}
                                        </div>
                                      )}
                                      {evidence && <small>Confidence: {Math.round(evidence.confidence * 100)}%</small>}
                                    </article>
                                  );
                                })}
                            </div>
                          </>
                        )}
                      </div>
                    ) : reviewMode === "requirements" ? (
                      <div className="requirements-panel">
                        {analysisRun && (
                          <div className="analysis-summary">
                            <span><strong>{analysisRun.requirementsAccepted}</strong> accepted</span>
                            <span>
                              <strong>{Math.max(0, analysisRun.requirementsTotal - analysisRun.requirementsAccepted)}</strong> rejected
                            </span>
                            <span>{analysisRun.model} · {analysisRun.promptVersion}</span>
                          </div>
                        )}
                        {analysisRun?.warnings?.length > 0 && (
                          <div className="analysis-warning">
                            Run note: {analysisRun.warnings.join(" · ")}
                          </div>
                        )}
                        {analysisRun?.errorMessage && (
                          <div className="error-message">{analysisRun.errorMessage}</div>
                        )}
                        {["queued", "running"].includes(analysisStatus) ? (
                          <div className="empty large">GPT-4.1 is reading each page and validating its citations…</div>
                        ) : requirements.length === 0 ? (
                          <div className="empty large">
                            No requirements extracted yet. Start the AI analysis when the document is ready.
                          </div>
                        ) : (
                          <div className="requirements-table-wrap">
                            <table className="requirements-table">
                              <thead>
                                <tr>
                                  <th>Severity</th>
                                  <th>Requirement</th>
                                  <th>Category</th>
                                  <th>Source</th>
                                  <th>Confidence</th>
                                </tr>
                              </thead>
                              <tbody>
                                {requirements.map((requirement) => (
                                  <tr key={requirement.id}>
                                    <td>
                                      <span className={`severity severity-${requirement.severity}`}>
                                        {requirement.severity}
                                      </span>
                                    </td>
                                    <td>
                                      <strong>{requirement.statement}</strong>
                                      <blockquote>“{requirement.sourceExcerpt}”</blockquote>
                                      {requirement.reviewNote && <small>{requirement.reviewNote}</small>}
                                    </td>
                                    <td>{requirement.category}</td>
                                    <td>
                                      <button
                                        type="button"
                                        className="page-source-btn"
                                        onClick={() => {
                                          const targetPage = pages.find(
                                            (page) => page.pageNumber === requirement.sourcePage,
                                          );
                                          setActivePageNumber(requirement.sourcePage);
                                          setFocusedCitation(requirement);
                                          setViewerMode(targetPage?.pageImagePath ? "image" : "pdf");
                                          setEditingOcr(false);
                                          setReviewMode("pages");
                                        }}
                                      >
                                        Page {requirement.sourcePage} →
                                      </button>
                                    </td>
                                    <td>{Math.round(requirement.confidence * 100)}%</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </div>
                    ) : (
                    <>
                    {/* Quick jump navigation chips */}
                    <div className="page-chips-container">
                      <span className="page-chips-label">Quick Jump:</span>
                      <div className="page-chips-list">
                        {pages.map((page) => (
                          <button
                            key={`chip-${page.pageNumber}`}
                            type="button"
                            className={`page-chip ${page.pageNumber === activePageNumber ? "active" : ""} ${page.extractionMethod === "ocr" ? "chip-ocr" : ""}`}
                            onClick={() => handleSelectPage(page.pageNumber)}
                            title={`Jump to Page ${page.pageNumber} (${page.extractionMethod})`}
                          >
                            P.{page.pageNumber}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Side-by-side split grid: 1-to-1 Page Comparison */}
                    <div className="side-by-side-grid">
                      {/* Left: Focused Extracted Text for the Active Page */}
                      <div className="pages-pane focused-pane">
                        <div className="pane-header">
                          <div className="page-title-group">
                            <span className="page-number-pill">Page {activePageNumber}</span>
                            <h3>Extracted Text & Data</h3>
                          </div>
                          <div className="pane-header-actions">
                            <span className={`method-badge method-${activePage?.extractionMethod || "text"}`}>
                              {(activePage?.extractionMethod || "text").toUpperCase()}
                              {activePage?.confidence != null ? ` · ${Math.round(activePage.confidence * 100)}%` : ""}
                            </span>
                            <button
                              type="button"
                              className="copy-btn"
                              onClick={() => {
                                if (activePage?.text) {
                                  navigator.clipboard.writeText(activePage.text);
                                }
                              }}
                              title="Copy extracted text to clipboard"
                            >
                              📋 Copy Text
                            </button>
                            {activePage?.extractionMethod === "ocr" && (
                              <button
                                type="button"
                                className="copy-btn correction-btn"
                                onClick={() => {
                                  setCorrectionText(activePage.text || "");
                                  setEditingOcr((current) => !current);
                                }}
                              >
                                ✏️ Correct OCR
                              </button>
                            )}
                          </div>
                        </div>

                        {/* Metadata pills (Engine, Quality score, Character count) */}
                        <div className="page-metadata-bar">
                          <span className="meta-pill">
                            📄 <strong>{activePage?.text ? activePage.text.length : 0}</strong> characters
                          </span>
                          {activePage?.warnings
                            ?.filter((w) => w.startsWith("OCR_ENGINE:"))
                            .map((w) => (
                              <span key={w} className="meta-pill meta-engine">
                                ⚙️ Engine: {w.replace("OCR_ENGINE:", "")}
                              </span>
                            ))}
                          {activePage?.warnings
                            ?.filter((w) => w.startsWith("OCR_QUALITY:"))
                            .map((w) => (
                              <span key={w} className="meta-pill meta-quality">
                                ⭐ Quality: {Math.round(Number(w.replace("OCR_QUALITY:", "")) * 100)}%
                              </span>
                            ))}
                          {activePage?.warnings?.includes("OCR_CACHE:hit") && (
                            <span className="meta-pill" title="Résultat OCR relu depuis le cache Redis (même document, même page)">
                              ♻️ Cache OCR
                            </span>
                          )}
                        </div>

                        {/* Functional Warnings (excluding technical tags) */}
                        {activePage?.warnings?.some(
                          (w) => !w.startsWith("OCR_ENGINE:") && !w.startsWith("OCR_QUALITY:") && !w.startsWith("OCR_CACHE:")
                        ) && (
                          <div className="page-warning-box">
                            ⚠️ {activePage.warnings
                              .filter((w) => !w.startsWith("OCR_ENGINE:") && !w.startsWith("OCR_QUALITY:") && !w.startsWith("OCR_CACHE:"))
                              .join(", ")}
                          </div>
                        )}

                        {activeCitation && (
                          <div className="citation-focus-card">
                            <strong>Focused source passage</strong>
                            <span>{activeCitation}</span>
                          </div>
                        )}

                        {editingOcr && (
                          <div className="ocr-correction-editor">
                            <p>
                              Correct only what you can verify on the scanned page. The original OCR text is kept in revision history, and saving starts a new AI analysis.
                            </p>
                            <textarea
                              value={correctionText}
                              onChange={(event) => setCorrectionText(event.target.value)}
                              rows={16}
                            />
                            <div>
                              <button type="button" onClick={saveOcrCorrection} disabled={savingCorrection}>
                                {savingCorrection ? "Saving…" : "Save correction and reanalyze"}
                              </button>
                              <button type="button" className="secondary-btn" onClick={() => setEditingOcr(false)}>
                                Cancel
                              </button>
                            </div>
                          </div>
                        )}

                        {/* Full-height readable text display */}
                        <div className="page-text-wrapper">
                          <pre className="page-text-content">
                            <CitationText text={activePage?.text || ""} citation={activeCitation} />
                          </pre>
                        </div>

                        {/* Page Footer Navigation */}
                        <div className="pane-footer-nav">
                          <button
                            type="button"
                            className="nav-page-btn"
                            disabled={activePageNumber <= 1}
                            onClick={handlePrevPage}
                          >
                            ◀ Previous (Page {activePageNumber - 1})
                          </button>
                          <span className="page-indicator-text">
                            Viewing <strong>Page {activePageNumber}</strong> of {pages.length}
                          </span>
                          <button
                            type="button"
                            className="nav-page-btn"
                            disabled={activePageNumber >= pages.length}
                            onClick={handleNextPage}
                          >
                            Next (Page {activePageNumber + 1}) ▶
                          </button>
                        </div>
                      </div>

                      {/* Right: Embedded Interactive Document Viewer */}
                      <div className="viewer-pane">
                        <div className="viewer-toolbar">
                          <div className="viewer-page-controls">
                            <button
                              type="button"
                              className="nav-page-btn"
                              disabled={activePageNumber <= 1}
                              onClick={handlePrevPage}
                              title="Previous page"
                            >
                              ◀
                            </button>
                            <span className="viewer-page-counter">
                              Page <strong>{activePageNumber}</strong> of {pages.length}
                            </span>
                            <button
                              type="button"
                              className="nav-page-btn"
                              disabled={activePageNumber >= pages.length}
                              onClick={handleNextPage}
                              title="Next page"
                            >
                              ▶
                            </button>
                          </div>

                          <div className="viewer-mode-controls">
                            <button
                              type="button"
                              className={`mode-toggle-btn ${viewerMode === "pdf" ? "active" : ""}`}
                              onClick={() => setViewerMode("pdf")}
                            >
                              📄 Original PDF
                            </button>
                            {hasPageImage && (
                              <button
                                type="button"
                                className={`mode-toggle-btn ${viewerMode === "image" ? "active" : ""}`}
                                onClick={() => setViewerMode("image")}
                                title="View OCR rendered scan image"
                              >
                                🔍 OCR Scan
                              </button>
                            )}
                          </div>
                        </div>

                        <div className="viewer-viewport">
                          {viewerMode === "pdf" ? (
                            <iframe
                              key={`pdf-${selectedTender.id}-${activePageNumber}`}
                              src={`/api/tenders/${selectedTender.id}/file#page=${activePageNumber}&view=FitH${activeCitation ? `&search=${encodeURIComponent(activeCitation)}` : ""}`}
                              title={`Tender PDF Page ${activePageNumber}`}
                              className="pdf-frame"
                            />
                          ) : hasPageImage ? (
                            <div className="page-image-wrapper">
                              <div className="ocr-info-bar">
                                <span>High-resolution OCR rendered page {activePageNumber}</span>
                                {activePage?.confidence != null && (
                                  <span>Confidence: {Math.round(activePage.confidence * 100)}%</span>
                                )}
                              </div>
                              <div className="scan-stage">
                                <img
                                  src={`/api/tenders/${selectedTender.id}/pages/${activePageNumber}/image`}
                                  alt={`Rendered scan of page ${activePageNumber}`}
                                  className="page-scan-img"
                                />
                                {highlightedRegions.map((region, index) => {
                                  const xs = region.polygon.map((point) => point[0]);
                                  const ys = region.polygon.map((point) => point[1]);
                                  const left = Math.min(...xs) / region.imageWidth * 100;
                                  const top = Math.min(...ys) / region.imageHeight * 100;
                                  const width = (Math.max(...xs) - Math.min(...xs)) / region.imageWidth * 100;
                                  const height = (Math.max(...ys) - Math.min(...ys)) / region.imageHeight * 100;
                                  return (
                                    <span
                                      key={`${region.text}-${index}`}
                                      className="scan-citation-highlight"
                                      style={{ left: `${left}%`, top: `${top}%`, width: `${width}%`, height: `${height}%` }}
                                    />
                                  );
                                })}
                              </div>
                            </div>
                          ) : (
                            <div className="empty large">
                              No OCR scan image for this digital page. Viewing PDF mode recommended.
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                    </>
                    )}
                  </>
                )}
              </>
            )}
          </div>
        </section>
      </main>
    </div>
  );
}

export default App;
