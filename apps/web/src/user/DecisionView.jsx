import React from "react";
import { ContradictionsCard, MarketComparisonCard } from "./InsightsView.jsx";
import { DECISION_LABELS, decisionSentence } from "./summary.js";

function PageLink({ requirement, onOpenPage }) {
  if (!requirement) return null;
  return (
    <button type="button" className="u-page-link" onClick={() => onOpenPage(requirement)}>
      Page {requirement.sourcePage} de l'avis
    </button>
  );
}

function List({ title, hint, items, tone, onOpenPage, empty }) {
  return (
    <section className={`u-card u-list tone-${tone}`}>
      <header>
        <h3>{title} <span className="u-count">{items.length}</span></h3>
        {hint && <p>{hint}</p>}
      </header>
      {items.length ? (
        <ul>
          {items.map((item, index) => (
            <li key={`${item.text ?? item.reason}-${index}`}>
              <span>
                {item.text ?? item.reason}
                {item.confidence !== undefined && <em className="u-confidence">Confiance IA : {Math.round(item.confidence * 100)} %</em>}
                {item.detail && <small className="u-detail">{item.detail}</small>}
              </span>
              <PageLink requirement={item.requirement} onOpenPage={onOpenPage} />
            </li>
          ))}
        </ul>
      ) : <p className="u-empty">{empty}</p>}
    </section>
  );
}

/** The Go / No-Go answer, then what blocks, what to do before submitting, and what to watch. */
export function DecisionView({ summary, insights, onOpenPage }) {
  if (!summary) {
    return (
      <div className="u-decision">
        <p className="u-empty">La décision apparaîtra dès que le Qualifier aura terminé.</p>
        <ContradictionsCard contradictions={insights?.contradictions} meta={insights?.contradictionsMeta} onOpenPage={onOpenPage} />
      </div>
    );
  }
  const isGo = summary.decision === "go";
  return (
    <div className="u-decision">
      <section className={`u-verdict ${isGo ? "is-go" : "is-nogo"}`}>
        <div className="u-verdict-top">
          <span className="u-verdict-label">Décision Go / No-Go</span>
          <span className={`u-verdict-tag ${isGo ? "tag-go" : "tag-nogo"}`}>
            {isGo
              ? "Conditions de participation remplies"
              : summary.decision === "no_go"
                ? `${summary.blockers.length} condition(s) éliminatoire(s) non remplie(s)`
                : "Conditions à confirmer"}
          </span>
        </div>
        <strong>{DECISION_LABELS[summary.decision] ?? summary.decision}</strong>
        <p>{decisionSentence(summary.decision)}</p>
      </section>

      {/* The cahier asks for the blockers first: they decide the go / no-go on their own. */}
      {summary.blockers.length > 0 && (
        <List
          title="Points bloquants"
          hint="Chacun suffit à faire rejeter l'offre."
          items={summary.blockers}
          tone="danger"
          onOpenPage={onOpenPage}
        />
      )}

      <div className="u-decision-grid">
        <div className="u-decision-col">
          <List
            title="Actions avant le dépôt"
            hint="Pièces à renouveler, joindre ou signer. Ce ne sont pas des motifs de rejet si elles sont faites à temps."
            items={summary.actions}
            tone="action"
            onOpenPage={onOpenPage}
            empty="Aucune action particulière détectée."
          />

          {summary.toCheck.length > 0 && (
            <List
              title="À vérifier par vous"
              hint="L'agent n'est pas sûr de ces points (confiance faible) : il vous laisse trancher en lisant la page indiquée."
              items={summary.toCheck.slice(0, 8)}
              tone="check"
              onOpenPage={onOpenPage}
            />
          )}

          <List
            title="Risques sur la note technique"
            hint="Ils n'entraînent pas un No-Go à eux seuls, mais pèsent sur l'évaluation."
            items={summary.risks}
            tone="risk"
            onOpenPage={onOpenPage}
            empty="Aucun risque particulier détecté."
          />
        </div>

        <div className="u-decision-col">
          <ContradictionsCard
            contradictions={insights?.contradictions}
            meta={insights?.contradictionsMeta}
            onOpenPage={onOpenPage}
          />
          <MarketComparisonCard comparison={insights?.marketComparison} />
        </div>
      </div>
    </div>
  );
}
