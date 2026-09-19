import React, { useCallback, useEffect, useMemo, useState } from "react";
import { CompliancePanel } from "./CompliancePanel.jsx";

const STATUS_LABELS = {
  generated: "Généré",
  needs_review: "À revoir",
  approved: "Validé",
  rejected: "Rejeté",
};

async function requestJson(url, options = {}) {
  const response = await fetch(url, {
    headers: { "Content-Type": "application/json" },
    ...options,
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.message || result.error || `Request failed (${response.status})`);
  return result;
}

const SOURCE_ICONS = { reference_project: "📁", team_member: "👤", company_profile: "🏢", past_proposal: "📘", company_document: "📄" };

function shortLabel(source, company) {
  // A reference reads better by its client and year than by its (often repeated) subject.
  const reference = source.kind === "reference_project" ? company?.references.find((item) => item.id === source.id) : null;
  const label = reference ? `${reference.client} (${reference.startYear})` : source.label.split(/\s+Objet\s*:/i)[0];
  return label.length > 48 ? `${label.slice(0, 45)}…` : label;
}

/**
 * Renders section text, highlights every "[À COMPLÉTER : …]" marker, and shows under each
 * paragraph the sources it was written from: one click opens the underlying company data.
 */
function SectionText({ content, paragraphSources = [], company = null }) {
  const [open, setOpen] = useState(null);
  return content.split(/\n{2,}/).map((paragraph, index) => {
    const sources = paragraphSources[index] ?? [];
    const opened = sources.find((source) => open === `${index}-${source.id}`);
    return (
      <div className="traced-paragraph" key={index}>
        <p>
          {paragraph.split(/(\[À COMPLÉTER[^\]]*\])/i).map((part, partIndex) =>
            /^\[À COMPLÉTER/i.test(part)
              ? <mark className="to-complete" key={partIndex}>{part}</mark>
              : <React.Fragment key={partIndex}>{part}</React.Fragment>,
          )}
        </p>
        {company && sources.length > 0 && (
          <div className="paragraph-sources">
            <span>Source{sources.length > 1 ? "s" : ""} :</span>
            {sources.map((source) => (
              <button
                type="button"
                key={source.id}
                className={`paragraph-source ${open === `${index}-${source.id}` ? "active" : ""}`}
                title={source.label}
                onClick={() => setOpen(open === `${index}-${source.id}` ? null : `${index}-${source.id}`)}
              >
                {SOURCE_ICONS[source.kind] ?? "📄"} {shortLabel(source, company)}
              </button>
            ))}
          </div>
        )}
        {opened && <div className="paragraph-source-detail">{describeSource(opened, company) || opened.label}</div>}
      </div>
    );
  });
}

function describeSource(source, company) {
  if (source.kind === "reference_project") {
    const reference = company.references.find((item) => item.id === source.id);
    if (!reference) return null;
    return `${reference.client} — ${reference.title}. Secteur ${reference.sector}, ${reference.amountHtMad.toLocaleString("fr-FR")} MAD HT, début ${reference.startYear}, ${reference.durationMonths} mois, attestation de bonne exécution: ${reference.hasCompletionCertificate ? "oui" : "non"}.`;
  }
  if (source.kind === "team_member") {
    const member = company.team.find((item) => item.id === source.id);
    if (!member) return null;
    return `${member.initials}, ${member.role}, ${member.yearsExperience} ans d'expérience. ${member.degree}. Certifications: ${member.certifications.join(", ") || "aucune"}.`;
  }
  if (source.kind === "company_profile" && company.profile) {
    const profile = company.profile;
    return `${profile.legalName}, ${profile.employeeCount} personnes, créée en ${profile.establishedYear}. Certifications: ${profile.certifications.join(", ")}.`;
  }
  const document = company.documents.find((item) => item.id === source.id);
  return document ? `${document.title} (${document.fileName})` : null;
}

function SectionCard({ section, requirementsById, company, openFindings = 0, onOpenPage, onChanged }) {
  const [mode, setMode] = useState("view");
  const [draft, setDraft] = useState(section.content);
  const [note, setNote] = useState("");
  const [instruction, setInstruction] = useState("");
  const [openSource, setOpenSource] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const regenerating = ["queued", "running"].includes(section.queueStatus);

  useEffect(() => {
    if (mode === "view") setDraft(section.content);
  }, [section.content, mode]);

  async function run(action) {
    setBusy(true);
    setError("");
    try {
      await action();
      setMode("view");
      setNote("");
      setInstruction("");
      await onChanged();
    } catch (actionError) {
      setError(actionError.message);
    } finally {
      setBusy(false);
    }
  }

  const saveEdit = () => run(() => requestJson(`/api/proposal-sections/${section.id}`, {
    method: "PATCH",
    body: JSON.stringify({ content: draft, instruction: note || undefined }),
  }));
  const approve = () => run(() => requestJson(`/api/proposal-sections/${section.id}/approve`, { method: "POST", body: "{}" }));
  const reopen = () => run(() => requestJson(`/api/proposal-sections/${section.id}/reopen`, { method: "POST", body: "{}" }));
  const regenerate = () => run(() => requestJson(`/api/proposal-sections/${section.id}/regenerate`, {
    method: "POST",
    body: JSON.stringify({ instruction: instruction || undefined }),
  }));

  return (
    <article className={`proposal-section proposal-${section.status}`}>
      <header className="proposal-section-heading">
        <span className="proposal-order">{section.order + 1}</span>
        <h3>{section.title}</h3>
        <span className={`section-status section-status-${section.status}`}>{STATUS_LABELS[section.status]}</span>
        {section.lastEditedBy === "human" && <span className="human-badge">Modifié par un humain</span>}
        {regenerating && <span className="human-badge">Régénération en cours…</span>}
        {openFindings > 0 && <span className="section-findings">{openFindings} point(s) de conformité</span>}
        <span className="section-version">v{section.version}</span>
      </header>

      {section.warnings.length > 0 && (
        <div className="section-warnings">
          <strong>Le validateur a signalé :</strong>
          <ul>{section.warnings.map((item) => <li key={item}>{item}</li>)}</ul>
        </div>
      )}
      {section.missingItems.length > 0 && (
        <div className="section-missing">
          <strong>À compléter par l'équipe :</strong>
          <ul>{section.missingItems.map((item) => <li key={item}>{item}</li>)}</ul>
        </div>
      )}

      {mode === "edit" ? (
        <div className="section-editor">
          <label className="editor-label" htmlFor={`text-${section.id}`}>Texte de la section — modifiez directement ici</label>
          <textarea id={`text-${section.id}`} value={draft} onChange={(event) => setDraft(event.target.value)} rows={14} />
          <label className="editor-label" htmlFor={`note-${section.id}`}>Consigne pour l'IA (facultatif) — ne modifie pas le texte, guide les prochaines rédactions</label>
          <input
            id={`note-${section.id}`}
            type="text"
            value={note}
            onChange={(event) => setNote(event.target.value)}
            placeholder="Ex. : toujours mentionner le référent sécurité"
          />
          {draft.trim() === section.content.trim() && (
            <p className="section-hint">Le texte n'a pas encore été modifié : écrivez votre changement dans la zone « Texte de la section ».</p>
          )}
          <div className="section-actions">
            <button type="button" className="primary" onClick={saveEdit} disabled={busy || !draft.trim() || draft.trim() === section.content.trim()}>Enregistrer la correction</button>
            <button type="button" onClick={() => setMode("view")} disabled={busy}>Annuler</button>
          </div>
        </div>
      ) : mode === "regenerate" ? (
        <div className="section-editor">
          <input
            type="text"
            value={instruction}
            onChange={(event) => setInstruction(event.target.value)}
            placeholder="Ex. : détailler la recette, ton plus formel, mettre en avant la sécurité…"
          />
          <p className="section-hint">Le texte actuel est conservé dans l'historique avant d'être remplacé.</p>
          <div className="section-actions">
            <button type="button" className="primary" onClick={regenerate} disabled={busy}>Régénérer avec cette consigne</button>
            <button type="button" onClick={() => setMode("view")} disabled={busy}>Annuler</button>
          </div>
        </div>
      ) : (
        <div className="section-content"><SectionText content={section.content} paragraphSources={section.paragraphSources} company={company} /></div>
      )}

      {section.requirementIds.length > 0 && (
        <div className="section-links">
          <span className="section-links-label">Exigences traitées</span>
          {section.requirementIds.map((id) => {
            const requirement = requirementsById.get(id);
            if (!requirement) return null;
            return (
              <button type="button" className="page-source-btn" key={id} title={requirement.statement} onClick={() => onOpenPage(requirement)}>
                Page {requirement.sourcePage} · {requirement.statement.slice(0, 60)}{requirement.statement.length > 60 ? "…" : ""}
              </button>
            );
          })}
        </div>
      )}
      {section.evidenceSources.length > 0 && (
        <div className="section-links">
          <span className="section-links-label">Preuves citées</span>
          {section.evidenceSources.map((source) => (
            <button
              type="button"
              key={`${source.kind}-${source.id}`}
              className={`evidence-chip ${openSource === source.id ? "active" : ""}`}
              title={source.label}
              onClick={() => setOpenSource(openSource === source.id ? null : source.id)}
            >
              {source.label.length > 70 ? `${source.label.slice(0, 67)}…` : source.label}
            </button>
          ))}
        </div>
      )}
      {openSource && (
        <div className="evidence-detail">
          {describeSource(section.evidenceSources.find((item) => item.id === openSource), company) || "Source introuvable dans les données entreprise."}
        </div>
      )}

      {error && <p className="error-message">{error}</p>}
      {mode === "view" && (
        <div className="section-actions">
          {section.status === "approved" ? (
            <button type="button" onClick={reopen} disabled={busy}>Rouvrir</button>
          ) : (
            <>
              <button type="button" className="primary" onClick={approve} disabled={busy || regenerating}>Valider</button>
              <button type="button" onClick={() => setMode("edit")} disabled={busy || regenerating}>Modifier</button>
              <button type="button" onClick={() => setMode("regenerate")} disabled={busy || regenerating}>Régénérer avec une consigne</button>
            </>
          )}
        </div>
      )}
    </article>
  );
}

export function ProposalPanel({ tenderId, decision, requirements, onOpenPage }) {
  const [data, setData] = useState(null);
  const [compliance, setCompliance] = useState(null);
  const [company, setCompany] = useState({ profile: null, documents: [], references: [], team: [] });
  const [error, setError] = useState("");
  const [starting, setStarting] = useState(false);

  const load = useCallback(async () => {
    try {
      const [proposal, review] = await Promise.all([
        requestJson(`/api/tenders/${tenderId}/proposal`),
        requestJson(`/api/tenders/${tenderId}/compliance`),
      ]);
      setData(proposal);
      setCompliance(review);
    } catch (loadError) {
      setError(loadError.message);
    }
  }, [tenderId]);

  useEffect(() => {
    load();
    requestJson("/api/company").then(setCompany).catch(() => {});
  }, [load]);

  const busy = ["queued", "running"].includes(data?.queueStatus)
    || ["queued", "running"].includes(compliance?.queueStatus)
    || data?.sections?.some((item) => ["queued", "running"].includes(item.queueStatus));
  useEffect(() => {
    if (!busy) return undefined;
    const timer = window.setInterval(load, 2500);
    return () => window.clearInterval(timer);
  }, [busy, load]);

  const requirementsById = useMemo(() => new Map(requirements.map((item) => [item.id, item])), [requirements]);

  async function generate() {
    let force = false;
    if (decision !== "go") {
      force = window.confirm(`La décision actuelle est « ${decision ?? "non qualifiée"} ». Rédiger quand même un mémoire technique ?`);
      if (!force) return;
    }
    setStarting(true);
    setError("");
    try {
      await requestJson(`/api/tenders/${tenderId}/proposal`, { method: "POST", body: JSON.stringify({ force }) });
      await load();
    } catch (startError) {
      setError(startError.message);
    } finally {
      setStarting(false);
    }
  }

  const sections = data?.sections ?? [];
  const approved = sections.filter((item) => item.status === "approved").length;
  const toComplete = sections.reduce((total, item) => total + item.missingItems.length, 0);
  const run = data?.run;

  return (
    <div className="proposal-panel">
      <div className="proposal-toolbar">
        <div>
          <h3>{data?.proposal?.title ?? "Mémoire technique"}</h3>
          {sections.length > 0 && (
            <p className="proposal-progress">
              {approved}/{sections.length} sections validées · {toComplete} point(s) à compléter
            </p>
          )}
        </div>
        <div className="section-actions">
          <button type="button" className="qualify-btn" onClick={generate} disabled={starting || busy || !decision}>
            {busy ? "Rédaction en cours…" : sections.length ? "Régénérer le mémoire" : "Générer le mémoire technique"}
          </button>
          {sections.length > 0 && (
            <a
              className="external-link-btn"
              href={`/api/tenders/${tenderId}/proposal/export.docx`}
              title="État actuel du mémoire, marqué « Document de travail »."
            >
              Télécharger le brouillon (DOCX)
            </a>
          )}
          {data?.finalVersion && (
            <a
              className="external-link-btn final-download"
              href={`/api/tenders/${tenderId}/proposal/final.docx`}
              title="Version figée au moment de la validation : elle ne change plus, même si une section est modifiée ensuite."
            >
              Version finale n° {data.finalVersion.version} — validée le {new Date(data.finalVersion.approvedAt).toLocaleDateString("fr-FR")} (DOCX)
            </a>
          )}
        </div>
      </div>

      {!decision && <div className="qualification-note">Lancez d'abord le Go / No-Go : le mémoire s'appuie sur ses constats.</div>}
      {decision && decision !== "go" && (
        <div className="section-warnings">
          La décision est « {{ no_go: "NO-GO", needs_review: "à vérifier" }[decision] ?? decision} ». Un mémoire peut être rédigé après confirmation, mais les points bloquants restent à traiter.
        </div>
      )}
      {sections.length > 0 && (
        <div className="qualification-note">
          Les sections modifiées par un humain ou validées ne sont jamais écrasées par une nouvelle génération.
        </div>
      )}
      {error && <p className="error-message">{error}</p>}
      {run?.status === "failed" && <p className="error-message">La rédaction a échoué : {run.errorMessage}</p>}

      {sections.length > 0 && (
        <CompliancePanel
          tenderId={tenderId}
          compliance={compliance}
          sections={sections}
          requirementsById={requirementsById}
          onOpenPage={onOpenPage}
          onChanged={load}
        />
      )}

      {busy && sections.length === 0 ? (
        <div className="empty large">Le Writer rédige les sections à partir des preuves de l'entreprise…</div>
      ) : sections.length === 0 ? (
        <div className="empty large">Aucun mémoire pour cet appel d'offres. Générez-le après le Go / No-Go.</div>
      ) : (
        <div className="proposal-sections">
          {sections.map((section) => (
            <SectionCard
              key={section.id}
              section={section}
              requirementsById={requirementsById}
              company={company}
              openFindings={(compliance?.findings ?? []).filter((item) => item.proposalSectionId === section.id && item.status === "open" && ["blocker", "error"].includes(item.severity)).length}
              onOpenPage={onOpenPage}
              onChanged={load}
            />
          ))}
        </div>
      )}
    </div>
  );
}
