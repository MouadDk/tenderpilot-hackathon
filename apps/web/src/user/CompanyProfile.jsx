import React, { useCallback, useEffect, useRef, useState } from "react";
import { requestJson } from "./api.js";

const DOCUMENT_NAMES = {
  social_security_certificate: "Attestation CNSS",
  tax_certificate: "Attestation fiscale",
  commercial_register: "Certificat du registre de commerce",
  professional_insurance: "Assurance RC professionnelle",
};

function frenchDate(iso) {
  if (!iso) return "—";
  const [year, month, day] = iso.split("-");
  return `${day}/${month}/${year}`;
}

function toInput(field, value) {
  if (field.type === "list") return (value ?? []).join(", ");
  if (field.type === "bool") return Boolean(value);
  return value ?? "";
}

function fromInput(field, value) {
  if (field.type === "number") return value === "" ? undefined : Number(value);
  if (field.type === "list") return String(value).split(",").map((item) => item.trim()).filter(Boolean);
  return value;
}

function display(field, value) {
  if (field.type === "bool") return value ? "✓ Oui" : "✗ Non";
  if (field.type === "list") return (value ?? []).join(", ") || "—";
  if (field.type === "money") return `${Number(value).toLocaleString("fr-FR")} MAD`;
  return value ?? "—";
}

/** A list of records (references, CVs) the user can add to, correct and delete. */
function EditableTable({ title, hint, items, fields, empty, onSave, onDelete }) {
  const [editing, setEditing] = useState(null);
  const [draft, setDraft] = useState({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  function start(item) {
    setError("");
    setEditing(item?.id ?? "new");
    setDraft(Object.fromEntries(fields.map((field) => [field.key, toInput(field, item?.[field.key] ?? field.default)])));
  }

  async function save() {
    setBusy(true);
    setError("");
    try {
      const values = Object.fromEntries(fields.map((field) => [field.key, fromInput(field, draft[field.key])]));
      await onSave(values, editing === "new" ? undefined : editing);
      setEditing(null);
    } catch (saveError) {
      setError(saveError.message);
    } finally {
      setBusy(false);
    }
  }

  async function remove(item) {
    if (!window.confirm(`Supprimer « ${item[fields[0].key]} » du profil ?`)) return;
    setBusy(true);
    try {
      await onDelete(item.id);
    } catch (deleteError) {
      setError(deleteError.message);
    } finally {
      setBusy(false);
    }
  }

  const form = (
    <div className="u-form">
      {fields.map((field) => (
        <label key={field.key} className={field.type === "bool" ? "is-check" : ""}>
          <span>{field.label}</span>
          {field.type === "bool" ? (
            <input type="checkbox" checked={Boolean(draft[field.key])} onChange={(event) => setDraft({ ...draft, [field.key]: event.target.checked })} />
          ) : field.options ? (
            <select value={draft[field.key]} onChange={(event) => setDraft({ ...draft, [field.key]: event.target.value })}>
              {field.options.map((option) => <option key={option} value={option}>{option}</option>)}
            </select>
          ) : (
            <input
              type={field.type === "number" || field.type === "money" ? "number" : "text"}
              value={draft[field.key]}
              placeholder={field.type === "list" ? "séparés par des virgules" : ""}
              onChange={(event) => setDraft({ ...draft, [field.key]: event.target.value })}
            />
          )}
        </label>
      ))}
      <div className="u-actions">
        <button type="button" className="u-primary" disabled={busy} onClick={save}>{busy ? "Enregistrement…" : "Enregistrer"}</button>
        <button type="button" className="u-secondary" disabled={busy} onClick={() => setEditing(null)}>Annuler</button>
      </div>
    </div>
  );

  return (
    <section className="u-card u-profile-block">
      <header className="u-profile-head">
        <div>
          <h3>{title} <span className="u-count">{items.length}</span></h3>
          {hint && <p>{hint}</p>}
        </div>
        {editing === null && <button type="button" className="u-secondary" onClick={() => start(null)}>＋ Ajouter</button>}
      </header>
      {error && <p className="u-error">{error}</p>}
      {editing === "new" && form}
      <div className="u-table-wrap">
        <table className="u-table">
          <thead>
            <tr>
              {fields.filter((field) => !field.hidden).map((field) => <th key={field.key}>{field.label}</th>)}
              <th aria-label="Actions" />
            </tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <React.Fragment key={item.id}>
                <tr>
                  {fields.filter((field) => !field.hidden).map((field) => <td key={field.key}>{display(field, item[field.key])}</td>)}
                  <td className="u-row-actions">
                    <button type="button" onClick={() => start(item)} disabled={editing !== null}>Modifier</button>
                    <button type="button" onClick={() => remove(item)} disabled={editing !== null || busy}>Supprimer</button>
                  </td>
                </tr>
                {editing === item.id && (
                  <tr>
                    <td colSpan={fields.length + 1}>{form}</td>
                  </tr>
                )}
              </React.Fragment>
            ))}
          </tbody>
        </table>
      </div>
      {!items.length && <p className="u-empty">{empty}</p>}
    </section>
  );
}

/**
 * Certifications and sectors. A typed value must never be lost in silence: it is committed
 * by the button, by Enter, and by leaving the field, and the row says when it is saved.
 * These values decide eligibility — adding ISO 22301 here is what turns a tender's verdict
 * around — so a discarded keystroke is a wrong decision later.
 */
function ChipsField({ label, hint, values, onChange }) {
  const [value, setValue] = useState("");
  const [pending, setPending] = useState(false);
  const [saved, setSaved] = useState("");
  const [error, setError] = useState("");

  async function apply(next, message) {
    setPending(true);
    setError("");
    try {
      await onChange(next);
      setSaved(message);
      window.setTimeout(() => setSaved(""), 2500);
    } catch (saveError) {
      setError(saveError.message);
    } finally {
      setPending(false);
    }
  }

  async function commit() {
    const entry = value.trim();
    if (!entry) return;
    if (values.some((item) => item.toLocaleLowerCase("fr") === entry.toLocaleLowerCase("fr"))) {
      setValue("");
      setError(`« ${entry} » est déjà dans la liste.`);
      return;
    }
    setValue("");
    await apply([...values, entry], `« ${entry} » ajouté`);
  }

  return (
    <div className="u-chips-field">
      <span>
        {label}
        {pending && <em className="u-chips-state">enregistrement…</em>}
        {!pending && saved && <em className="u-chips-state is-saved">{saved} ✓</em>}
      </span>
      {hint && <p className="u-chips-hint">{hint}</p>}
      <div className="u-chips">
        {values.map((item) => (
          <span key={item} className="u-chip">
            {item}
            <button
              type="button"
              aria-label={`Retirer ${item}`}
              disabled={pending}
              onClick={() => apply(values.filter((entry) => entry !== item), `« ${item} » retiré`)}
            >
              ×
            </button>
          </span>
        ))}
        <input
          value={value}
          placeholder="Ajouter…"
          disabled={pending}
          onChange={(event) => { setValue(event.target.value); setError(""); }}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              commit();
            }
            if (event.key === "Escape") setValue("");
          }}
        />
        <button type="button" className="u-chip-add" disabled={pending || !value.trim()} onClick={commit}>
          ＋ Ajouter
        </button>
      </div>
      {error && <p className="u-error">{error}</p>}
    </div>
  );
}

/** Identity, revenue, certifications and sectors: the fields the Qualifier checks first. */
function IdentityBlock({ profile, onSave }) {
  const [draft, setDraft] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const revenueYears = Object.keys(profile.annualRevenueHtMad).sort();
  const average = revenueYears.length
    ? revenueYears.reduce((total, year) => total + profile.annualRevenueHtMad[year], 0) / revenueYears.length
    : 0;

  async function save(changes) {
    setBusy(true);
    setError("");
    try {
      await onSave(changes);
      setDraft(null);
    } catch (saveError) {
      setError(saveError.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="u-card u-profile-block">
      <header className="u-profile-head">
        <div>
          <h3>{profile.legalName}</h3>
          <p>{profile.legalForm} · {profile.headquarters} · créée en {profile.establishedYear} · ICE {profile.id}</p>
        </div>
        {!draft && (
          <button type="button" className="u-secondary" onClick={() => setDraft({
            legalName: profile.legalName,
            legalForm: profile.legalForm,
            headquarters: profile.headquarters,
            establishedYear: profile.establishedYear,
            employeeCount: profile.employeeCount,
            revenue: { ...profile.annualRevenueHtMad },
          })}
          >
            Modifier
          </button>
        )}
      </header>
      {error && <p className="u-error">{error}</p>}
      {draft ? (
        <div className="u-form">
          {[["legalName", "Raison sociale"], ["legalForm", "Forme juridique"], ["headquarters", "Siège"]].map(([key, label]) => (
            <label key={key}><span>{label}</span><input value={draft[key]} onChange={(event) => setDraft({ ...draft, [key]: event.target.value })} /></label>
          ))}
          {[["establishedYear", "Année de création"], ["employeeCount", "Effectif permanent"]].map(([key, label]) => (
            <label key={key}><span>{label}</span><input type="number" value={draft[key]} onChange={(event) => setDraft({ ...draft, [key]: event.target.value })} /></label>
          ))}
          {Object.keys(draft.revenue).sort().map((year) => (
            <label key={year}>
              <span>Chiffre d'affaires HT {year} (MAD)</span>
              <input type="number" value={draft.revenue[year]} onChange={(event) => setDraft({ ...draft, revenue: { ...draft.revenue, [year]: event.target.value } })} />
            </label>
          ))}
          <div className="u-actions">
            <button type="button" className="u-primary" disabled={busy} onClick={() => save({
              legalName: draft.legalName,
              legalForm: draft.legalForm,
              headquarters: draft.headquarters,
              establishedYear: Number(draft.establishedYear),
              employeeCount: Number(draft.employeeCount),
              annualRevenueHtMad: Object.fromEntries(Object.entries(draft.revenue).map(([year, value]) => [year, Number(value)])),
            })}
            >
              {busy ? "Enregistrement…" : "Enregistrer"}
            </button>
            <button type="button" className="u-secondary" disabled={busy} onClick={() => setDraft(null)}>Annuler</button>
          </div>
        </div>
      ) : (
        <div className="u-facts">
          <div><span>Effectif permanent</span><strong>{profile.employeeCount} personnes</strong></div>
          {revenueYears.map((year) => (
            <div key={year}><span>CA HT {year}</span><strong>{profile.annualRevenueHtMad[year].toLocaleString("fr-FR")} MAD</strong></div>
          ))}
          <div><span>CA moyen ({revenueYears.length} ans)</span><strong>{Math.round(average).toLocaleString("fr-FR")} MAD</strong></div>
        </div>
      )}
      <ChipsField
        label="Certifications détenues"
        hint="Le Qualifier compare chaque certification exigée à cette liste. Tapez puis « Ajouter » (ou Entrée) ; relancez ensuite l'analyse de l'avis concerné."
        values={profile.certifications}
        // onSave, not the local save(): that one swallows the error and closes the identity
        // form, so a failed write would be reported as saved.
        onChange={(certifications) => onSave({ certifications })}
      />
      <ChipsField
        label="Secteurs couverts"
        hint="Sert à compter vos références par secteur."
        values={profile.sectors}
        onChange={(sectors) => onSave({ sectors })}
      />
    </section>
  );
}

function AttestationsBlock({ documents, onSaveDates }) {
  const [editing, setEditing] = useState(null);
  const [dates, setDates] = useState({});
  const [error, setError] = useState("");
  const today = new Date().toISOString().slice(0, 10);
  const attestations = documents.filter((item) => DOCUMENT_NAMES[item.type]);

  async function save(id) {
    setError("");
    try {
      await onSaveDates(id, dates);
      setEditing(null);
    } catch (saveError) {
      setError(saveError.message);
    }
  }

  return (
    <section className="u-card u-profile-block">
      <header className="u-profile-head">
        <div>
          <h3>Attestations <span className="u-count">{attestations.length}</span></h3>
          <p>Leur validité est comparée à la date limite de chaque avis : une pièce expirée devient une action « à renouveler », pas un No-Go.</p>
        </div>
      </header>
      {error && <p className="u-error">{error}</p>}
      <div className="u-table-wrap">
        <table className="u-table">
          <thead><tr><th>Pièce</th><th>Délivrée le</th><th>Expire le</th><th>Aujourd'hui</th><th aria-label="Actions" /></tr></thead>
          <tbody>
            {attestations.map((item) => (
              <tr key={item.id}>
                <td>{DOCUMENT_NAMES[item.type]}</td>
                {editing === item.id ? (
                  <>
                    <td><input type="date" value={dates.issuedAt} onChange={(event) => setDates({ ...dates, issuedAt: event.target.value })} /></td>
                    <td><input type="date" value={dates.expiresAt} onChange={(event) => setDates({ ...dates, expiresAt: event.target.value })} /></td>
                    <td />
                    <td className="u-row-actions">
                      <button type="button" onClick={() => save(item.id)}>Enregistrer</button>
                      <button type="button" onClick={() => setEditing(null)}>Annuler</button>
                    </td>
                  </>
                ) : (
                  <>
                    <td>{frenchDate(item.issuedAt)}</td>
                    <td>{frenchDate(item.expiresAt)}</td>
                    <td>
                      <span className={`u-badge ${item.expiresAt && item.expiresAt >= today ? "tone-go" : "tone-nogo"}`}>
                        {item.expiresAt && item.expiresAt >= today ? "Valide" : "Expirée"}
                      </span>
                    </td>
                    <td className="u-row-actions">
                      <button type="button" onClick={() => { setEditing(item.id); setDates({ issuedAt: item.issuedAt ?? "", expiresAt: item.expiresAt ?? "" }); }}>
                        Mettre à jour
                      </button>
                    </td>
                  </>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function PastProposalsBlock({ documents, onUpload, onDelete }) {
  const input = useRef(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const proposals = documents.filter((item) => item.type === "other");

  async function upload(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setBusy(true);
    setError("");
    try {
      await onUpload(file);
    } catch (uploadError) {
      setError(uploadError.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="u-card u-profile-block">
      <header className="u-profile-head">
        <div>
          <h3>Offres passées <span className="u-count">{proposals.length}</span></h3>
          <p>Vos mémoires techniques déjà rendus : le Writer s'en inspire pour la méthodologie et le planning, sans reprendre leurs clients.</p>
        </div>
        <button type="button" className="u-secondary" disabled={busy} onClick={() => input.current?.click()}>
          {busy ? "Lecture du PDF…" : "＋ Ajouter un mémoire (PDF)"}
        </button>
        <input ref={input} type="file" accept="application/pdf,.pdf" hidden onChange={upload} />
      </header>
      {error && <p className="u-error">{error}</p>}
      <ul className="u-doc-list">
        {proposals.map((item) => (
          <li key={item.id}>
            <span>{item.title.split(/\s+Objet\s*:/i)[0]}</span>
            <button type="button" className="u-text-link" onClick={() => {
              if (window.confirm("Retirer ce mémoire du profil ?")) onDelete(item.id).catch((deleteError) => setError(deleteError.message));
            }}
            >
              Retirer
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

const REFERENCE_FIELDS = [
  { key: "client", label: "Client" },
  { key: "sector", label: "Secteur" },
  { key: "title", label: "Objet" },
  { key: "amountHtMad", label: "Montant HT", type: "money" },
  { key: "startYear", label: "Début", type: "number", default: new Date().getFullYear() },
  { key: "durationMonths", label: "Durée (mois)", type: "number", default: 6 },
  { key: "hasCompletionCertificate", label: "Attestation de bonne exécution", type: "bool" },
  { key: "description", label: "Description", hidden: true, default: "" },
];

const TEAM_FIELDS = [
  { key: "initials", label: "Initiales" },
  { key: "role", label: "Poste" },
  { key: "yearsExperience", label: "Années d'expérience", type: "number" },
  { key: "degree", label: "Diplôme" },
  { key: "certifications", label: "Certifications", type: "list", default: [] },
  { key: "languages", label: "Langues", type: "list", default: [] },
];

/** « L'entreprise renseigne son profil une seule fois » : everything the agents reuse. */
export function CompanyProfile() {
  const [company, setCompany] = useState(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    try {
      setCompany(await requestJson("/api/company"));
    } catch (loadError) {
      setError(loadError.message);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function change(request) {
    const result = await request();
    setNotice(result?.index?.warning ?? "Profil enregistré. Relancez l'analyse d'un avis pour tenir compte de ce changement.");
    await load();
  }

  const send = (url, method, body) => requestJson(url, { method, body: JSON.stringify(body) });

  if (error) return <p className="u-error">{error}</p>;
  if (!company?.profile) return <p className="u-empty">Chargement du profil…</p>;
  return (
    <div className="u-profile">
      <header>
        <p className="u-eyebrow">Renseigné une fois, réutilisé pour chaque appel d'offres</p>
        <h2>Profil entreprise</h2>
        <p className="u-hint">
          Le Qualifier compare chaque avis à ces données, et le Writer ne cite que ce qui figure ici : ce qui manque apparaît
          « à compléter » dans le mémoire, jamais inventé.
        </p>
        {notice && <p className="u-notice">{notice}</p>}
      </header>

      <IdentityBlock profile={company.profile} onSave={(changes) => change(() => send("/api/company/profile", "PUT", changes))} />
      <AttestationsBlock
        documents={company.documents}
        onSaveDates={(id, dates) => change(() => send(`/api/company/documents/${id}/dates`, "PUT", dates))}
      />
      <EditableTable
        title="Références"
        hint="Le Qualifier les compte par secteur ; le Writer les cite avec client, montant, année et attestation."
        items={company.references}
        fields={REFERENCE_FIELDS}
        empty="Aucune référence."
        onSave={(values, id) => change(() => send(id ? `/api/company/references/${id}` : "/api/company/references", id ? "PUT" : "POST", values))}
        onDelete={(id) => change(() => requestJson(`/api/company/references/${id}`, { method: "DELETE" }))}
      />
      <EditableTable
        title="Équipe (CV)"
        hint="Le plan d'affectation choisit les CV qui couvrent l'expérience minimale exigée par chaque avis."
        items={company.team}
        fields={TEAM_FIELDS}
        empty="Aucun CV."
        onSave={(values, id) => change(() => send(id ? `/api/company/team/${id}` : "/api/company/team", id ? "PUT" : "POST", values))}
        onDelete={(id) => change(() => requestJson(`/api/company/team/${id}`, { method: "DELETE" }))}
      />
      <PastProposalsBlock
        documents={company.documents}
        onUpload={(file) => change(async () => {
          const body = new FormData();
          body.append("file", file);
          const response = await fetch("/api/company/past-proposals", { method: "POST", body });
          const result = await response.json().catch(() => ({}));
          if (!response.ok) throw new Error(result.message || `Erreur ${response.status}`);
          return result;
        })}
        onDelete={(id) => change(() => requestJson(`/api/company/past-proposals/${id}`, { method: "DELETE" }))}
      />
    </div>
  );
}
