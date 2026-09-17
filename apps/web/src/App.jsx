import React, { useEffect, useState } from "react";

export function App() {
  const [apiHealth, setApiHealth] = useState(null);

  useEffect(() => {
    fetch("/api/health")
      .then((res) => res.json())
      .then((data) => setApiHealth(data))
      .catch(() => setApiHealth({ status: "offline" }));
  }, []);

  return (
    <div className="container">
      <header className="header">
        <div className="logo">
          <span>⚡</span> TenderPilot
        </div>
        <div className="badge">
          <span className="status-indicator"></span>
          <span>Core Monorepo Ready</span>
        </div>
      </header>

      <main>
        <div className="card">
          <h2>Tender Ingestion & Qualification Engine</h2>
          <p style={{ marginTop: "0.5rem", color: "var(--text-secondary)" }}>
            Welcome to TenderPilot. The Fastify API, React application, worker entry point, PostgreSQL with pgvector, and shared packages are scaffolded.
          </p>

          <div className="grid">
            <div style={{ background: "rgba(255, 255, 255, 0.03)", padding: "1.25rem", borderRadius: "8px" }}>
              <h3 style={{ fontSize: "1rem", color: "var(--accent-cyan)" }}>API Status</h3>
              <p style={{ marginTop: "0.5rem", fontSize: "0.9rem" }}>
                {apiHealth ? `Status: ${apiHealth.status}` : "Connecting to Fastify API..."}
              </p>
            </div>
            <div style={{ background: "rgba(255, 255, 255, 0.03)", padding: "1.25rem", borderRadius: "8px" }}>
              <h3 style={{ fontSize: "1rem", color: "var(--accent-indigo)" }}>Next Milestone</h3>
              <p style={{ marginTop: "0.5rem", fontSize: "0.9rem" }}>
                Step 3: Vertical slice (PDF Upload, Text Extraction, PostgreSQL storage).
              </p>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}

export default App;
