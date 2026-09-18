import React, { useCallback, useEffect, useState } from "react";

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

  const refresh = useCallback(async () => {
    try {
      const [healthResponse, tendersResponse] = await Promise.all([
        fetch("/api/health"),
        fetch("/api/tenders"),
      ]);
      const health = await healthResponse.json();
      const tenderData = await tendersResponse.json();
      setApiHealth(health);
      setTenders(tenderData.tenders ?? []);

      if (selectedTender) {
        const updated = (tenderData.tenders ?? []).find(
          (tender) => tender.id === selectedTender.id,
        );
        if (updated) setSelectedTender(updated);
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
    setUploading(true);
    setError("");

    try {
      const body = new FormData();
      body.append("file", file);
      const response = await fetch("/api/tenders", { method: "POST", body });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || result.error || "Upload failed");
      setSelectedTender(result.tender);
      setActivePageNumber(1);
      setFile(null);
      form.reset();
      await refresh();
    } catch (uploadError) {
      setError(uploadError.message);
    } finally {
      setUploading(false);
    }
  }

  const serviceState = apiHealth?.services ?? {};
  const activePage = pages.find((p) => p.pageNumber === activePageNumber) || pages[0] || null;
  const hasPageImage = Boolean(activePage?.pageImagePath);

  function handleSelectPage(pageNumber) {
    setActivePageNumber(pageNumber);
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

                {selectedTender.errorMessage && <p className="error-message">{selectedTender.errorMessage}</p>}

                {pages.length === 0 ? (
                  <p className="empty">Status: {selectedTender.status}. Waiting for extracted pages…</p>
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
                        </div>

                        {/* Functional Warnings (excluding technical tags) */}
                        {activePage?.warnings?.some(
                          (w) => !w.startsWith("OCR_ENGINE:") && !w.startsWith("OCR_QUALITY:")
                        ) && (
                          <div className="page-warning-box">
                            ⚠️ {activePage.warnings
                              .filter((w) => !w.startsWith("OCR_ENGINE:") && !w.startsWith("OCR_QUALITY:"))
                              .join(", ")}
                          </div>
                        )}

                        {/* Full-height readable text display */}
                        <div className="page-text-wrapper">
                          <pre className="page-text-content">
                            {activePage?.text || "No readable text found for this page."}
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
                              src={`/api/tenders/${selectedTender.id}/file#page=${activePageNumber}&view=FitH`}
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
                              <img
                                src={`/api/tenders/${selectedTender.id}/pages/${activePageNumber}/image`}
                                alt={`Rendered scan of page ${activePageNumber}`}
                                className="page-scan-img"
                              />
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
          </div>
        </section>
      </main>
    </div>
  );
}

export default App;
