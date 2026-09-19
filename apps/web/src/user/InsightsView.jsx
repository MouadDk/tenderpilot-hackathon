import React, { useState } from "react";

const LEVEL_ICONS = { ok: "✅", info: "ℹ️", watch: "⚠️" };

function formatAmount(value) {
  return `${new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 1 }).format(value / 1_000_000)} M MAD`;
}

function CopyButton({ text }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="u-text-link"
      onClick={() => {
        navigator.clipboard?.writeText(text).then(() => setCopied(true), () => {});
        window.setTimeout(() => setCopied(false), 1500);
      }}
    >
      {copied ? "Copiée ✓" : "Copier la question"}
    </button>
  );
}

/** Contradictions inside the tender file itself, each with its two pages and a question for the buyer. */
export function ContradictionsCard({ contradictions, meta, onOpenPage }) {
  if (!contradictions) return null;
  if (!contradictions.length) {
    return (
      <section className="u-card u-insight u-insight-clean">
        <h3>Cohérence du dossier <span className="u-count">0</span></h3>
        <p>
          Aucune contradiction interne détectée : délais, cautionnement, estimation et bordereau, grille de notation,
          expérience du chef de projet et dates ont été recoupés entre les pages
          {meta?.modelProposed !== undefined ? ", puis relus par l'IA" : ""}.
        </p>
      </section>
    );
  }
  return (
    <section className="u-card u-insight tone-contradiction">
      <header>
        <h3>Contradictions dans le dossier <span className="u-count">{contradictions.length}</span></h3>
        <p>Le dossier se contredit lui-même. Posez la question au maître d'ouvrage avant la date limite des demandes d'éclaircissement.</p>
      </header>
      <ul>
        {contradictions.map((item) => (
          <li key={item.id}>
            <div className="u-insight-head">
              <strong>{item.subject}</strong>
              {item.detectedBy === "code"
                ? <span className="u-badge is-verified">Vérifié par le code</span>
                : <span className="u-badge is-check">Proposé par l'IA · confiance {Math.round(item.confidence * 100)} % · à confirmer</span>}
            </div>
            <p>{item.message}</p>
            <div className="u-actions">
              {item.sources.map((source, index) => (
                <button
                  key={`${source.page}-${index}`}
                  type="button"
                  className="u-page-link"
                  title={source.quote}
                  onClick={() => onOpenPage({ sourcePage: source.page, sourceExcerpt: source.quote })}
                >
                  Page {source.page}
                </button>
              ))}
            </div>
            <blockquote className="u-question-draft">
              <span>Question à poser :</span> {item.question}
              <CopyButton text={item.question} />
            </blockquote>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The contracts already won by the company that look like this tender, and what they say about it. */
export function MarketComparisonCard({ comparison }) {
  if (!comparison) return null;
  const { tender, similar, benchmarks, pastProposals } = comparison;
  return (
    <section className="u-card u-insight tone-market">
      <header>
        <h3>Vos marchés similaires déjà attribués <span className="u-count">{similar.length}</span></h3>
        <p>
          Comparaison calculée par le code à partir de vos références
          {tender?.sector ? ` (secteur recherché : ${tender.sector})` : ""}
          {tender?.estimateHt ? `, marché estimé à ${formatAmount(tender.estimateHt)} HT` : ""}
          {tender?.durationMonths ? ` sur ${tender.durationMonths} mois` : ""}.
        </p>
      </header>
      {benchmarks.length > 0 && (
        <ul className="u-benchmarks">
          {benchmarks.map((item) => (
            <li key={item.kind} className={`level-${item.level}`}>
              <span aria-hidden="true">{LEVEL_ICONS[item.level] ?? "•"}</span> {item.message}
            </li>
          ))}
        </ul>
      )}
      {similar.length ? (
        <div className="u-table-scroll">
          <table className="u-similar">
            <thead>
              <tr><th>Client</th><th>Objet</th><th>Année</th><th>Montant HT</th><th>Durée</th><th>Pourquoi</th></tr>
            </thead>
            <tbody>
              {similar.map((item) => (
                <tr key={item.id}>
                  <td>{item.client}<small>{item.sector}{item.hasCompletionCertificate ? " · attestation ✓" : " · sans attestation"}</small></td>
                  <td>{item.title}</td>
                  <td>{item.startYear}</td>
                  <td>{formatAmount(item.amountHtMad)}</td>
                  <td>{item.durationMonths} mois</td>
                  <td>{item.reasons.map((reason) => <span key={reason} className="u-chip">{reason}</span>)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <p className="u-empty">Aucun marché comparable dans vos références : le mémoire devra s'appuyer sur d'autres éléments.</p>}
      {pastProposals?.length > 0 && (
        <p className="u-detail">
          Mémoires déjà rendus les plus proches : {pastProposals.map((item) => `${item.label} (${Math.round(item.similarity * 100)} %)`).join(" ; ")}.
        </p>
      )}
    </section>
  );
}
