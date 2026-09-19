import React, { useState } from "react";

const CODE_LABELS = {
  ELIMINATORY_BLOCKER: "Critère éliminatoire",
  CERTIFICATION_NOT_HELD: "Certification non détenue",
  UNSUPPORTED_NUMBER: "Chiffre non justifié",
  REFERENCE_FACT_MISMATCH: "Référence mal attribuée",
  TEAM_FACT_MISMATCH: "CV mal attribué",
  ATTESTATION_VALIDITY_CLAIM: "Validité d'attestation affirmée",
  INTERNAL_IDENTIFIER: "Identifiant interne",
  CONTENT_TO_COMPLETE: "À compléter",
  REQUIREMENT_NOT_ADDRESSED: "Exigence non traitée",
  PROPOSAL_OUTDATED: "Mémoire obsolète",
  TEAM_SHORTFALL_HIDDEN: "Écart d'équipe masqué",
  REFERENCE_SHORTFALL_HIDDEN: "Écart de références masqué",
  SUBMISSION_ACTION: "Pièce / action avant dépôt",
  TECHNICAL_SCORE_THRESHOLD: "Seuil de note technique",
  UNREADABLE_PAGES: "Pages non lues",
  OCR_PAGES: "Pages OCR à relire",
  MISSING_SECTION: "Section manquante",
  MODEL_REVIEW_UNAVAILABLE: "Revue IA indisponible",
  CONTRADICTION_WITH_TENDER: "Contradiction avec le CPS",
  UNSUPPORTED_CLAIM: "Affirmation non prouvée",
  EVASIVE_ANSWER: "Réponse évasive",
};

const SEVERITY_LABELS = { blocker: "Bloquant", error: "Erreur", warning: "Attention", info: "Info" };
const STATUS_LABELS = { resolved: "Résolu", accepted_risk: "Risque accepté" };

async function requestJson(url, options = {}) {
  const response = await fetch(url, { headers: { "Content-Type": "application/json" }, ...options });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.message || result.error || `Request failed (${response.status})`);
  return result;
}

function FindingRow({ finding, sectionTitle, requirement, onOpenPage, onChanged }) {
  const [accepting, setAccepting] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function update(status, reason) {
    setBusy(true);
    setError("");
    try {
      await requestJson(`/api/compliance-findings/${finding.id}`, {
        method: "PATCH",
        body: JSON.stringify({ status, note: reason }),
      });
      setAccepting(false);
      setNote("");
      await onChanged();
    } catch (updateError) {
      setError(updateError.message);
    } finally {
      setBusy(false);
    }
  }

  const closed = finding.status !== "open";
  return (
    <li className={`finding finding-${finding.severity} ${closed ? "finding-closed" : ""}`}>
      <div className="finding-heading">
        <span className={`finding-severity severity-${finding.severity}`}>{SEVERITY_LABELS[finding.severity]}</span>
        <strong>{CODE_LABELS[finding.code] ?? finding.code}</strong>
        {finding.origin === "model" && <span className="finding-origin">revue IA</span>}
        {finding.repairable && !closed && <span className="finding-origin">corrigeable par le Writer</span>}
        {closed && <span className="finding-status">{STATUS_LABELS[finding.status]}</span>}
        {sectionTitle && <span className="finding-section">{sectionTitle}</span>}
      </div>
      <p>{finding.message}</p>
      {finding.quote && <blockquote>« {finding.quote} »</blockquote>}
      {finding.resolutionNote && <p className="finding-note">Justification : {finding.resolutionNote}</p>}
      {requirement && (
        <button type="button" className="page-source-btn" onClick={() => onOpenPage(requirement)}>
          Page {requirement.sourcePage} de l'appel d'offres →
        </button>
      )}
      {accepting && (
        <div className="finding-accept">
          <input
            type="text"
            value={note}
            onChange={(event) => setNote(event.target.value)}
            placeholder="Pourquoi ce risque est-il accepté ? (obligatoire)"
          />
          <button type="button" className="primary" disabled={busy || note.trim().length < 5} onClick={() => update("accepted_risk", note)}>
            Confirmer
          </button>
          <button type="button" onClick={() => setAccepting(false)} disabled={busy}>Annuler</button>
        </div>
      )}
      {error && <p className="error-message">{error}</p>}
      {!accepting && finding.severity !== "info" && (
        <div className="section-actions">
          {closed ? (
            <button type="button" onClick={() => update("open")} disabled={busy}>Rouvrir</button>
          ) : (
            <>
              <button type="button" onClick={() => update("resolved")} disabled={busy}>Marquer résolu</button>
              <button type="button" onClick={() => setAccepting(true)} disabled={busy}>Accepter le risque</button>
            </>
          )}
        </div>
      )}
    </li>
  );
}

export function CompliancePanel({ tenderId, compliance, sections, requirementsById, onOpenPage, onChanged }) {
  const [starting, setStarting] = useState(false);
  const [approving, setApproving] = useState(false);
  const [showClosed, setShowClosed] = useState(false);
  const [error, setError] = useState("");

  const run = compliance?.run;
  const running = ["queued", "running"].includes(compliance?.queueStatus);
  const findings = compliance?.findings ?? [];
  const open = findings.filter((item) => item.status === "open");
  const counts = ["blocker", "error", "warning", "info"].map((severity) => [severity, open.filter((item) => item.severity === severity).length]);
  const sectionTitles = new Map(sections.map((section) => [section.id, section.title]));
  const gate = compliance?.gate;
  const approved = compliance?.proposal?.status === "approved" && gate?.canApprove;

  async function start() {
    setStarting(true);
    setError("");
    try {
      await requestJson(`/api/tenders/${tenderId}/compliance`, { method: "POST", body: "{}" });
      await onChanged();
    } catch (startError) {
      setError(startError.message);
    } finally {
      setStarting(false);
    }
  }

  async function approve() {
    setApproving(true);
    setError("");
    try {
      await requestJson(`/api/tenders/${tenderId}/proposal/approve`, { method: "POST", body: "{}" });
      await onChanged();
    } catch (approveError) {
      setError(approveError.message);
    } finally {
      setApproving(false);
    }
  }

  const visible = showClosed ? findings : open;
  return (
    <section className="compliance-review">
      <div className="proposal-toolbar">
        <div>
          <h3>Revue de conformité</h3>
          <p className="proposal-progress">
            {running
              ? "L'agent Compliance relit le mémoire et corrige ce qui peut l'être…"
              : run
                ? `Dernière revue : ${run.rounds} tour(s) de correction, ${run.sectionsRepaired} section(s) corrigée(s) automatiquement.`
                : "Pas encore de revue : lancez-la une fois le mémoire rédigé."}
          </p>
        </div>
        <div className="section-actions">
          <button type="button" className="qualify-btn" onClick={start} disabled={starting || running || !sections.length}>
            {running ? "Revue en cours…" : run ? "Relancer la conformité" : "Lancer la conformité"}
          </button>
          <button type="button" className="primary-approve" onClick={approve} disabled={approving || running || !gate?.canApprove || approved}>
            {approved ? "Mémoire validé" : "Valider le mémoire final"}
          </button>
        </div>
      </div>

      {run?.status === "failed" && <p className="error-message">La revue a échoué : {run.errorMessage}</p>}
      {run?.warnings?.length > 0 && <div className="qualification-note">{run.warnings.join(" · ")}</div>}
      {error && <p className="error-message">{error}</p>}

      {approved ? (
        <div className="gate gate-ok">Le mémoire est validé : toutes les sections sont approuvées et aucun point bloquant n'est ouvert. L'export DOCX est la version finale.</div>
      ) : gate && !gate.canApprove && (
        <div className="gate gate-refused">
          <strong>Validation refusée tant que :</strong>
          <ul>{gate.reasons.map((reason) => <li key={reason}>{reason}</li>)}</ul>
        </div>
      )}

      {run && (
        <>
          <div className="finding-counts">
            {counts.map(([severity, count]) => (
              <span key={severity} className={`finding-severity severity-${severity}`}>{SEVERITY_LABELS[severity]} : {count}</span>
            ))}
            <label className="finding-toggle">
              <input type="checkbox" checked={showClosed} onChange={(event) => setShowClosed(event.target.checked)} />
              Afficher les points traités
            </label>
          </div>
          {visible.length === 0 ? (
            <p className="empty">Aucun point ouvert.</p>
          ) : (
            <ul className="finding-list">
              {visible.map((finding) => (
                <FindingRow
                  key={finding.id}
                  finding={finding}
                  sectionTitle={sectionTitles.get(finding.proposalSectionId)}
                  requirement={requirementsById.get(finding.requirementId)}
                  onOpenPage={onOpenPage}
                  onChanged={onChanged}
                />
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
