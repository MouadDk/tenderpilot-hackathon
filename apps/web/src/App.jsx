import React, { useCallback, useEffect, useState } from "react";

export function App() {
  const [apiHealth, setApiHealth] = useState(null);
  const [tenders, setTenders] = useState([]);
  const [selectedTender, setSelectedTender] = useState(null);
  const [pages, setPages] = useState([]);
  const [file, setFile] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");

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
      .then((data) => setPages(data.pages ?? []))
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
                onClick={() => setSelectedTender(tender)}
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
                    <p className="eyebrow">Page review</p>
                    <h2>{selectedTender.sourceFileName}</h2>
                  </div>
                  <a href={`/api/tenders/${selectedTender.id}/file`} target="_blank" rel="noreferrer">
                    Open original PDF
                  </a>
                </div>
                {selectedTender.errorMessage && <p className="error-message">{selectedTender.errorMessage}</p>}
                {pages.length === 0 ? (
                  <p className="empty">Status: {selectedTender.status}. Waiting for extracted pages…</p>
                ) : (
                  <div className="pages">
                    {pages.map((page) => (
                      <article className="page" key={page.id}>
                        <div className="page-meta">
                          <strong>Page {page.pageNumber}</strong>
                          <span>
                            {page.extractionMethod}
                            {page.confidence != null ? " · " + Math.round(page.confidence * 100) + "%" : ""}
                          </span>
                        </div>
                        {page.warnings.length > 0 && (
                          <p className="warning">{page.warnings.join(", ")}</p>
                        )}
                        <pre>{page.text || "No embedded text was found."}</pre>
                      </article>
                    ))}
                  </div>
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
