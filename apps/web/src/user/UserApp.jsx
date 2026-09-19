import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CompanyProfile } from "./CompanyProfile.jsx";
import { GuidedWelcome } from "./GuidedWelcome.jsx";
import { TenderWorkspace } from "./TenderWorkspace.jsx";
import { requestJson, uploadTender } from "./api.js";
import { DECISION_LABELS } from "./summary.js";
import "./user.css";

/** The badge shown in the list: where the analysis stands, then its decision. */
function statusOf(tender, overview) {
  const run = overview?.run;
  if (run && ["queued", "running"].includes(run.status)) return { label: "Analyse en cours", tone: "running" };
  if (run?.status === "waiting_human") return { label: "Décision à prendre", tone: "waiting" };
  if (run?.status === "failed") return { label: run.interrupted ? "Interrompue" : "À vérifier", tone: "failed" };
  const decision = overview?.decision;
  if (decision) return { label: DECISION_LABELS[decision] ?? decision, tone: decision === "go" ? "go" : "nogo" };
  if (["uploaded", "queued", "processing"].includes(tender.status)) return { label: "Lecture du PDF", tone: "running" };
  return { label: "Nouveau", tone: "new" };
}

const SERVICE_NAMES = { api: "API", postgres: "PostgreSQL", redis: "Redis", ocr: "OCR" };

/** The three helpers below only describe what /api/health answered: nothing is assumed. */
function downServices(health) {
  return Object.entries(health?.services ?? {})
    .filter(([, state]) => state !== "ok")
    .map(([name]) => SERVICE_NAMES[name] ?? name);
}

function healthTone(health) {
  if (!health) return "unknown";
  if (health.status === "unreachable" || downServices(health).length) return "down";
  return health.ai?.missing?.length ? "warn" : "ok";
}

function healthTitle(health) {
  if (!health) return "État des services…";
  if (health.status === "unreachable") return "API injoignable";
  const down = downServices(health);
  if (down.length) return `${down.join(", ")} indisponible(s)`;
  return health.ai?.missing?.length ? "Clés d'IA manquantes" : "Tous les services répondent";
}

function healthDetail(health) {
  if (!health) return "Interrogation de /api/health";
  if (health.status === "unreachable") return "Vérifiez que le conteneur api est démarré";
  const down = downServices(health);
  if (down.length) return "L'analyse ne peut pas aboutir tant qu'un service manque";
  if (health.ai?.missing?.length) return `${health.ai.missing.length} variable(s) vide(s) dans .env`;
  return "API · PostgreSQL · Redis · OCR";
}

export function UserApp() {
  const [tenders, setTenders] = useState([]);
  const [overviews, setOverviews] = useState({});
  const [selectedId, setSelectedId] = useState(null);
  const [view, setView] = useState("tenders");
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [health, setHealth] = useState(null);
  const input = useRef(null);

  const refresh = useCallback(async () => {
    try {
      const { tenders: list } = await requestJson("/api/tenders");
      setTenders(list);
      const entries = await Promise.all(list.map(async (tender) => {
        const [pipeline, qualified] = await Promise.all([
          requestJson(`/api/tenders/${tender.id}/pipeline`).catch(() => null),
          requestJson(`/api/tenders/${tender.id}/qualification`).catch(() => null),
        ]);
        return [tender.id, { run: pipeline?.run ?? null, decision: qualified?.qualification?.decision ?? null }];
      }));
      setOverviews(Object.fromEntries(entries));
    } catch (loadError) {
      setError(loadError.message);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  // The footer reports what the API really answers, so a stopped service is visible here.
  useEffect(() => {
    let cancelled = false;
    const read = () => requestJson("/api/health")
      .then((result) => { if (!cancelled) setHealth(result); })
      .catch(() => { if (!cancelled) setHealth({ status: "unreachable" }); });
    read();
    const timer = window.setInterval(read, 15000);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, []);

  async function handleUpload(file) {
    if (!file) return;
    setUploading(true);
    setError("");
    try {
      const tender = await uploadTender(file);
      // One step for the user: the analysis starts as soon as the PDF is uploaded.
      await requestJson(`/api/tenders/${tender.id}/pipeline`, { method: "POST", body: "{}" }).catch(() => {});
      setSelectedId(tender.id);
      setView("tenders");
      await refresh();
    } catch (uploadError) {
      setError(uploadError.message);
    } finally {
      setUploading(false);
    }
  }

  function onFileInput(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    handleUpload(file);
  }

  // Filtered tenders for the enhanced sidebar
  const filteredTenders = useMemo(() => {
    return tenders.filter((tender) => {
      const name = tender.sourceFileName.toLowerCase();
      const matchesQuery = !searchQuery.trim() || name.includes(searchQuery.trim().toLowerCase());
      if (!matchesQuery) return false;

      if (statusFilter === "all") return true;
      const status = statusOf(tender, overviews[tender.id]);
      if (statusFilter === "running") return status.tone === "running" || status.tone === "waiting";
      if (statusFilter === "go") return status.tone === "go";
      if (statusFilter === "nogo") return status.tone === "nogo";
      return true;
    });
  }, [tenders, overviews, searchQuery, statusFilter]);

  const selected = tenders.find((item) => item.id === selectedId) ?? null;

  return (
    <div className="u-app">
      {/* Enhanced Sidebar */}
      <aside className="u-sidebar">
        <div className="u-sidebar-header">
          <div className="u-brand" onClick={() => { setSelectedId(null); setView("tenders"); }} style={{ cursor: "pointer" }}>
            <div className="u-brand-icon-wrap">
              <span className="u-brand-icon">⚡</span>
              <span className="u-brand-pulse" />
            </div>
            <div>
              <div className="u-brand-title-wrap">
                <strong>TenderPilot</strong>
                <span className="u-hackathon-pill">Hackathon AI</span>
              </div>
              <p>Équipe multi-agents spécialisée appels d'offres</p>
            </div>
          </div>

          <button
            type="button"
            className="u-primary u-upload-btn"
            disabled={uploading}
            onClick={() => input.current?.click()}
          >
            <span className="u-btn-icon">{uploading ? "⏳" : "＋"}</span>
            <span>{uploading ? "Analyse en cours…" : "Déposer un avis (PDF)"}</span>
          </button>
          <input ref={input} type="file" accept="application/pdf,.pdf" hidden onChange={onFileInput} />
          {error && <p className="u-error">{error}</p>}
        </div>

        <nav className="u-sidebar-nav">
          <button
            type="button"
            className={`u-nav-link ${view === "tenders" && selectedId === null ? "is-selected" : ""}`}
            onClick={() => { setSelectedId(null); setView("tenders"); }}
          >
            <span className="u-nav-icon">🧭</span>
            <div>
              <strong>Guide d'accueil</strong>
              <span>Dépôt, démo & parcours en 3 étapes</span>
            </div>
          </button>

          <button
            type="button"
            className={`u-nav-link ${view === "profile" ? "is-selected" : ""}`}
            onClick={() => setView("profile")}
          >
            <span className="u-nav-icon">🏢</span>
            <div>
              <strong>Profil entreprise</strong>
              <span>Références, CVs, attestations</span>
            </div>
          </button>
        </nav>

        {/* Tenders Section Header & Search */}
        <div className="u-sidebar-tenders-section">
          <div className="u-sidebar-section-title">
            <span className="u-eyebrow">Dossiers d'appels d'offres</span>
            <span className="u-count-badge">{tenders.length}</span>
          </div>

          {/* Quick Search in Sidebar */}
          {tenders.length > 0 && (
            <div className="u-sidebar-search">
              <input
                type="search"
                placeholder="Filtrer les dossiers…"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
              {searchQuery && (
                <button type="button" className="u-search-clear" onClick={() => setSearchQuery("")}>
                  ✕
                </button>
              )}
            </div>
          )}

          {/* Status Filter Tabs */}
          {tenders.length > 2 && (
            <div className="u-sidebar-filter-chips">
              <button
                type="button"
                className={statusFilter === "all" ? "is-active" : ""}
                onClick={() => setStatusFilter("all")}
              >
                Tous
              </button>
              <button
                type="button"
                className={statusFilter === "running" ? "is-active" : ""}
                onClick={() => setStatusFilter("running")}
              >
                En cours
              </button>
              <button
                type="button"
                className={statusFilter === "go" ? "is-active" : ""}
                onClick={() => setStatusFilter("go")}
              >
                GO
              </button>
              <button
                type="button"
                className={statusFilter === "nogo" ? "is-active" : ""}
                onClick={() => setStatusFilter("nogo")}
              >
                NO-GO
              </button>
            </div>
          )}

          {/* Tender List */}
          <ul className="u-tender-list">
            {filteredTenders.map((tender) => {
              const status = statusOf(tender, overviews[tender.id]);
              const isCurrent = view === "tenders" && tender.id === selectedId;
              return (
                <li key={tender.id}>
                  <button
                    type="button"
                    className={`u-tender-item ${isCurrent ? "is-selected" : ""}`}
                    onClick={() => { setSelectedId(tender.id); setView("tenders"); }}
                    title={tender.sourceFileName}
                  >
                    <div className="u-tender-item-left">
                      <span className="u-tender-file-icon">📄</span>
                      <span className="u-tender-name">{tender.sourceFileName.replace(/\.pdf$/i, "")}</span>
                    </div>
                    <span className={`u-badge tone-${status.tone}`}>
                      {status.tone === "running" && <span className="u-pulse-dot" />}
                      {status.label}
                    </span>
                  </button>
                </li>
              );
            })}
            {filteredTenders.length === 0 && tenders.length > 0 && (
              <li className="u-sidebar-empty">Aucun dossier correspondant</li>
            )}
            {tenders.length === 0 && (
              <li className="u-sidebar-empty">Déposez votre premier dossier PDF ci-dessus</li>
            )}
          </ul>
        </div>

        {/* Real state of the services, read from /api/health. */}
        <div className="u-sidebar-footer">
          <div className="u-system-status">
            <span className={`u-status-dot-green tone-${healthTone(health)}`} />
            <div>
              <strong>{healthTitle(health)}</strong>
              <span>{healthDetail(health)}</span>
            </div>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <main className="u-main">
        {view === "profile" ? (
          <CompanyProfile />
        ) : selected ? (
          <TenderWorkspace key={selected.id} tender={selected} onChanged={refresh} />
        ) : (
          <GuidedWelcome
            tenders={tenders}
            onSelectTender={(id) => { setSelectedId(id); setView("tenders"); }}
            onUploadFile={handleUpload}
            uploading={uploading}
          />
        )}
      </main>
    </div>
  );
}
