import React, { useMemo, useState } from "react";
import { SEVERITY_LABELS } from "./summary.js";

const SEVERITY_ORDER = { eliminatory: 0, mandatory: 1, optional: 2 };

const FILTERS = [
  ["all", "Toutes"],
  ["eliminatory", "Éliminatoires"],
  ["mandatory", "Obligatoires"],
  ["optional", "Optionnelles"],
];

/** The compliance matrix: every requirement, its type, and its source page in one click. */
export function RequirementsView({ requirements, onOpenPage }) {
  const [filter, setFilter] = useState("all");
  const [query, setQuery] = useState("");
  const counts = useMemo(() => requirements.reduce((total, item) => ({ ...total, [item.severity]: (total[item.severity] ?? 0) + 1 }), {}), [requirements]);
  // « Les points bloquants apparaissent en premier » (cahier, §03): eliminatory, then
  // mandatory, then optional; within a type, the document's order (page).
  const shown = [...requirements]
    .sort((left, right) => (SEVERITY_ORDER[left.severity] ?? 3) - (SEVERITY_ORDER[right.severity] ?? 3) || left.sourcePage - right.sourcePage)
    .filter((item) => filter === "all" || item.severity === filter)
    .filter((item) => !query.trim() || item.statement.toLowerCase().includes(query.trim().toLowerCase()));

  if (!requirements.length) return <p className="u-empty">Les exigences apparaîtront dès que l'Extractor aura lu l'avis.</p>;
  return (
    <div className="u-requirements">
      <div className="u-toolbar">
        <div className="u-filters" role="tablist">
          {FILTERS.map(([key, label]) => (
            <button key={key} type="button" className={filter === key ? "is-active" : ""} onClick={() => setFilter(key)}>
              {label} <span>{key === "all" ? requirements.length : counts[key] ?? 0}</span>
            </button>
          ))}
        </div>
        <input type="search" placeholder="Rechercher une exigence…" value={query} onChange={(event) => setQuery(event.target.value)} />
      </div>
      <ul className="u-requirement-list">
        {shown.map((item) => (
          <li key={item.id} className={`sev-${item.severity}`}>
            <div className="u-sev-cell">
              <span className={`u-sev sev-${item.severity}`}>{SEVERITY_LABELS[item.severity] ?? item.severity}</span>
              {item.confidence < 0.8 && <span className="u-low">À vérifier · confiance {Math.round(item.confidence * 100)} %</span>}
            </div>
            <div>
              <p>{item.statement}</p>
              <blockquote>« {item.sourceExcerpt} »</blockquote>
            </div>
            <button type="button" className="u-page-link" onClick={() => onOpenPage(item)}>Page {item.sourcePage}</button>
          </li>
        ))}
      </ul>
      {!shown.length && <p className="u-empty">Aucune exigence ne correspond à ce filtre.</p>}
    </div>
  );
}
