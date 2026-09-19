import React, { useState } from "react";

const WORKFLOW_STEPS = [
  {
    step: "01",
    title: "Dépôt & Numérisation",
    tag: "Ingestion Fiable",
    icon: "📄",
    description: "Lecture intégrale du dossier de consultation, page par page. OCR automatique sur les scans. Les pages illisibles sont signalées, jamais devinées.",
    highlights: ["OCR automatique", "Numéro de page conservé", "Pages illisibles déclarées"],
    tone: "cyan",
  },
  {
    step: "02",
    title: "Analyse Multi-Agents",
    tag: "Orchestration LangGraph",
    icon: "🤖",
    description: "5 agents spécialisés, orchestrés par un graphe LangGraph : extraction citée mot pour mot, détection des contradictions internes, qualification de l'éligibilité, puis boucle de correction.",
    highlights: ["Citations vérifiées en code", "Contradictions signalées", "Boucle de correction"],
    tone: "indigo",
  },
  {
    step: "03",
    title: "Décision & Mémoire",
    tag: "Livrable Actionnable",
    icon: "🎯",
    description: "Verdict Go / No-Go argumenté, points bloquants en premier, et mémoire technique section par section appuyé sur vos références réelles, exportable en Word.",
    highlights: ["Arbitrage Go / No-Go", "Mémoire sourcé", "Export DOCX"],
    tone: "success",
  },
];

const AGENT_TEAM = [
  { name: "Orchestrator", icon: "🧭", role: "Superviseur : planifie, relance & escalade" },
  { name: "Extractor", icon: "🔎", role: "Extraction des exigences & contradictions" },
  { name: "Qualifier", icon: "⚖️", role: "Qualification Go/No-Go & éligibilité" },
  { name: "Writer", icon: "✍️", role: "Rédaction sourcée du mémoire" },
  { name: "Compliance", icon: "🛡️", role: "Contrôle critique & auto-correction ↺" },
];

export function GuidedWelcome({ tenders = [], onSelectTender, onUploadFile, uploading = false }) {
  const [isDragOver, setIsDragOver] = useState(false);

  function handleDragOver(e) {
    e.preventDefault();
    setIsDragOver(true);
  }

  function handleDragLeave(e) {
    e.preventDefault();
    setIsDragOver(false);
  }

  function handleDrop(e) {
    e.preventDefault();
    setIsDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file && (file.type === "application/pdf" || file.name.endsWith(".pdf"))) {
      onUploadFile(file);
    }
  }

  return (
    <div className="u-welcome-guided">
      {/* Hero Header */}
      <header className="u-guided-hero">
        <div className="u-guided-badge">
          <span className="u-pulse-dot" />
          <span>Équipe de 5 agents · Marchés publics marocains</span>
        </div>
        <h1>Répondez aux appels d'offres sans y passer trois jours.</h1>
        <p className="u-guided-lead">
          Déposez un avis en PDF : cinq agents lisent le document, extraient chaque exigence avec sa page exacte,
          vérifient votre éligibilité, signalent les contradictions du dossier et rédigent votre mémoire technique
          à partir de vos références réelles.
        </p>

        {/* Value metrics strip */}
        <div className="u-guarantees-strip">
          <div className="u-guarantee-item">
            <span className="u-guarantee-icon">🛡️</span>
            <div>
              <strong>Aucun fait sans source</strong>
              <span>Chaque exigence porte sa page et sa citation</span>
            </div>
          </div>
          <div className="u-guarantee-item">
            <span className="u-guarantee-icon">↺</span>
            <div>
              <strong>Correction automatique</strong>
              <span>Boucle Compliance ⇄ Writer, 2 tours au plus</span>
            </div>
          </div>
          <div className="u-guarantee-item">
            <span className="u-guarantee-icon">⚖️</span>
            <div>
              <strong>Arbitrage Go / No-Go</strong>
              <span>Analyse des clauses éliminatoires</span>
            </div>
          </div>
          <div className="u-guarantee-item">
            <span className="u-guarantee-icon">📑</span>
            <div>
              <strong>Mémoire prêt à l'export</strong>
              <span>Document Word (DOCX), brouillon puis version figée</span>
            </div>
          </div>
        </div>
      </header>

      {/* Main Interactive Action: Drag & Drop Zone */}
      <section
        className={`u-upload-dropzone ${isDragOver ? "is-dragover" : ""} ${uploading ? "is-uploading" : ""}`}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        <div className="u-dropzone-content">
          <div className="u-dropzone-icon-wrap">
            <span className="u-dropzone-icon">{uploading ? "⏳" : "📥"}</span>
          </div>
          <div className="u-dropzone-text">
            <h3>{uploading ? "Analyse du PDF en cours…" : "Glissez-déposez votre dossier d'appel d'offres (DCE / PDF)"}</h3>
            <p>Règlement de Consultation (RC), CCTP, CPS ou avis de marché — jusqu'à 50 Mo</p>
          </div>
          <label className="u-primary u-dropzone-btn">
            {uploading ? "Chargement…" : "＋ Parcourir vos fichiers (PDF)"}
            <input
              type="file"
              accept="application/pdf,.pdf"
              hidden
              disabled={uploading}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) onUploadFile(file);
                e.target.value = "";
              }}
            />
          </label>
        </div>
      </section>

      {/* Demo Express: Quick-start with preloaded tenders */}
      {tenders.length > 0 && (
        <section className="u-demo-selector">
          <div className="u-demo-head">
            <span className="u-eyebrow">Démonstration Immédiate</span>
            <h3>Ou explorez un dossier déjà chargé en 1 clic</h3>
            <p>Cliquez sur un exemple ci-dessous pour voir l'équipe d'agents à l'œuvre :</p>
          </div>
          <div className="u-demo-grid">
            {tenders.slice(0, 4).map((tender) => (
              <button
                key={tender.id}
                type="button"
                className="u-demo-card"
                onClick={() => onSelectTender(tender.id)}
              >
                <div className="u-demo-card-icon">📄</div>
                <div className="u-demo-card-info">
                  <strong>{tender.sourceFileName.replace(/\.pdf$/i, "")}</strong>
                  <span>{tender.pageCount ? `${tender.pageCount} page(s) lue(s)` : "Document en cours de lecture"}</span>
                </div>
                <span className="u-demo-arrow">Accéder →</span>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* 3-Step Guided Roadmap */}
      <section className="u-workflow-roadmap">
        <div className="u-roadmap-head">
          <span className="u-eyebrow">Parcours Guidé</span>
          <h2>Comment fonctionne TenderPilot en 3 étapes clés</h2>
        </div>

        <div className="u-roadmap-grid">
          {WORKFLOW_STEPS.map((step) => (
            <div key={step.step} className={`u-roadmap-card tone-${step.tone}`}>
              <div className="u-roadmap-badge">
                <span className="u-step-number">{step.step}</span>
                <span className="u-step-tag">{step.tag}</span>
              </div>
              <div className="u-roadmap-icon-row">
                <span className="u-roadmap-icon">{step.icon}</span>
                <h3>{step.title}</h3>
              </div>
              <p className="u-roadmap-desc">{step.description}</p>
              <div className="u-roadmap-highlights">
                {step.highlights.map((item, idx) => (
                  <span key={idx} className="u-highlight-pill">✓ {item}</span>
                ))}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Meet the Agent Team */}
      <section className="u-team-preview">
        <div className="u-team-head">
          <span className="u-eyebrow">Équipe Spécialisée</span>
          <h3>5 Agents IA Spécialisés (Orchestrés par LangGraph)</h3>
        </div>
        <div className="u-team-grid">
          {AGENT_TEAM.map((agent) => (
            <div key={agent.name} className="u-team-member">
              <span className="u-team-icon">{agent.icon}</span>
              <strong>{agent.name}</strong>
              <small>{agent.role}</small>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
