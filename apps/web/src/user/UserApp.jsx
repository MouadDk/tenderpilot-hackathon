import React, { useCallback, useEffect, useRef, useState } from "react";
import { CompanyProfile } from "./CompanyProfile.jsx";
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

export function UserApp() {
  const [tenders, setTenders] = useState([]);
  const [overviews, setOverviews] = useState({});
  const [selectedId, setSelectedId] = useState(null);
  const [view, setView] = useState("tenders");
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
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

  async function onFile(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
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

  const selected = tenders.find((item) => item.id === selectedId) ?? null;
  return (
    <div className="u-app">
      <aside className="u-sidebar">
        <div className="u-brand">
          <span>⚡</span>
          <div>
            <strong>TenderPilot</strong>
            <p>Vos réponses aux appels d'offres, préparées par une équipe d'agents</p>
          </div>
        </div>
        <button type="button" className="u-primary u-upload" disabled={uploading} onClick={() => input.current?.click()}>
          {uploading ? "Téléversement…" : "＋ Déposer un avis (PDF)"}
        </button>
        <input ref={input} type="file" accept="application/pdf,.pdf" hidden onChange={onFile} />
        {error && <p className="u-error">{error}</p>}
        <button type="button" className={`u-nav ${view === "profile" ? "is-selected" : ""}`} onClick={() => setView("profile")}>
          🏢 Profil entreprise
          <span>références, CV, attestations</span>
        </button>
        <h3 className="u-sidebar-title">Appels d'offres <span>{tenders.length}</span></h3>
        <ul className="u-tender-list">
          {tenders.map((tender) => {
            const status = statusOf(tender, overviews[tender.id]);
            return (
              <li key={tender.id}>
                <button type="button" className={view === "tenders" && tender.id === selectedId ? "is-selected" : ""} onClick={() => { setSelectedId(tender.id); setView("tenders"); }}>
                  <span className="u-tender-name">{tender.sourceFileName.replace(/\.pdf$/i, "")}</span>
                  <span className={`u-badge tone-${status.tone}`}>{status.label}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </aside>

      <main className="u-main">
        {view === "profile" ? (
          <CompanyProfile />
        ) : selected ? (
          <TenderWorkspace key={selected.id} tender={selected} onChanged={refresh} />
        ) : (
          <section className="u-welcome">
            <h1>Répondez aux appels d'offres sans y passer trois jours.</h1>
            <p>
              Déposez un avis en PDF : une équipe d'agents lit le document, extrait chaque exigence avec sa page,
              vérifie votre éligibilité, rédige un brouillon de mémoire technique à partir de vos références réelles,
              puis le contrôle. Vous gardez la main à chaque étape.
            </p>
            <button type="button" className="u-primary" disabled={uploading} onClick={() => input.current?.click()}>
              ＋ Déposer un avis (PDF)
            </button>
            <p className="u-hint">Ou choisissez un appel d'offres dans la liste.</p>
          </section>
        )}
      </main>
    </div>
  );
}
