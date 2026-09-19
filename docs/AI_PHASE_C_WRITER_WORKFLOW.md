# AI Phase C — Writer Workflow

## What Phase C achieves

The Writer agent drafts the *mémoire technique* of a qualified tender, section by section. Every fact about the company points to a real source (profile, reference, CV, or past proposal). When evidence is missing, the Writer writes an explicit `[À COMPLÉTER : …]` marker instead of inventing content, and the section waits for a human.

## How information moves

```mermaid
flowchart TD
    Q[(Qualification: decision go)] --> P[Section plan, fixed in code]
    R[(Requirements)] --> P
    P --> E[Evidence per section, gathered in code]
    C[(Profile, references, CVs)] --> E
    K[(RAG: past proposals only)] --> E
    S[Staffing plan: CVs assigned to each required profile] --> E
    H[(Human edits and approved sections)] --> D
    E --> D[GPT-4.1 draft: paragraphs + sourceIds + missingItems]
    D --> V{Validator}
    V -->|violations, first attempt| D
    V -->|valid| G[(proposal_sections: generated)]
    V -->|still invalid or missing items| N[(proposal_sections: needs_review)]
```

## The seven sections

The structure follows what tenders ask for in the technical file (mémoire, références, CV, planning) and what the scoring grid rewards (méthodologie / PAQ, équipe, références):

1. Compréhension du besoin et engagements
2. Méthodologie et organisation du projet
3. Plan d'assurance qualité
4. Équipe proposée
5. Références similaires
6. Planning d'exécution
7. Moyens matériels et logiciels

Each requirement is routed to one section in code. Submission documents, revenue, and headcount conditions are not rewritten in the proposal.

## Guardrails

| Guardrail | Where |
| --- | --- |
| Facts come from the database; RAG only supplies past-proposal passages | `writer-sections.js` |
| The team section receives a staffing plan computed in code (required profiles, assigned CVs, shortfall) and only the assigned CVs | `writer-sections.js`, `qualification-rules.js` |
| Cited sources must belong to the section's evidence | `writer-validator.js` |
| Every factual number must appear in the cited sources, the requirements, or the tender object | `writer-validator.js` |
| A certification must be proven by a cited source | `writer-validator.js` |
| No claim that an administrative attestation is valid | `writer-validator.js` |
| No internal identifier (REF-, CV-, DOC-) in the text | `writer-validator.js` |
| A known gap (Qualifier `not_satisfied` or staffing shortfall) must be flagged with `[À COMPLÉTER]`, and no blanket "we meet everything" claim is allowed | `writer-validator.js` |
| One correction attempt with the violations as feedback, then `needs_review` | `writer.js` (LangGraph) |
| A section edited by a human or approved is never overwritten by a full regeneration; the check is enforced in SQL | `proposals.js` repository |
| An explicit regeneration keeps the previous text in `human_revisions` | `proposals.js` repository |
| Human corrections and approved sections are passed to the following sections | `writer.js` |
| After a human edit, the to-complete list is recomputed from the markers left in the text and old validator warnings are cleared | `proposals.js` service |
| Future commitments (deadlines, receptions, payment terms) are accepted with a commitment sentence, not listed as missing items; certification scope is never described beyond the source | `writer-prompt.js` |
| A run left in `running` by a stopped worker is reported as interrupted, so the interface never shows an endless running state | `run-state.js` |

## API

| Endpoint | Purpose |
| --- | --- |
| `POST /tenders/:id/proposal` | Queue the Writer. A non-Go tender requires `{ "force": true }`. |
| `GET /tenders/:id/proposal` | Proposal, sections, revisions, run audit, and queue state. |
| `PATCH /proposal-sections/:id` | Save a human edit (`content`, optional `instruction`). |
| `POST /proposal-sections/:id/approve` | Approve a section. Agent sections with validator warnings must be edited first. |
| `POST /proposal-sections/:id/reopen` | Return an approved section to review. |
| `POST /proposal-sections/:id/regenerate` | Rewrite one section with an optional instruction. |

## Verified on AO-2026-004 (scanned tender, Go)

- 7 sections generated with GPT-4.1, no validator warning left.
- Team: exactly the 5 CVs assigned by the staffing plan, and `[À COMPLÉTER : 1 ingénieur de développement supplémentaire (6 ans d'expérience minimale)]` for the missing developer.
- No attestation called valid, no ISO 45001 or ISO 22301 claim, no internal identifier, no blanket compliance claim.
- A human edit on the team section survived a full regeneration (6 generated, 1 protected).

## Review screen

The **Mémoire technique** tab (available once the tender is qualified) shows every section with its status, the requirements it answers, and the evidence it cites.

| Action | Effect |
| --- | --- |
| Générer / Régénérer le mémoire | Writes every section. Approved and human-edited sections are kept unchanged. A non-Go tender asks for confirmation first. |
| Valider | Approves the section. An agent section with validator warnings must be edited first. |
| Modifier | Opens the editor. Saving stores the previous text in `human_revisions`, marks the section as human-edited, and keeps the optional instruction for the next sections. |
| Régénérer avec une consigne | Rewrites one section with an instruction; the previous text stays in the history. |
| Exigences traitées | Opens the cited tender page. |
| Preuves citées | Shows the company evidence (reference, CV, profile, past proposal). |
| Télécharger en DOCX | Downloads the proposal. |

## DOCX export

`GET /tenders/:id/proposal/export.docx` produces a Word document built with the `docx` library: title, company, tender, the numbered sections, highlighted `[À COMPLÉTER]` markers, and an appendix of the evidence cited. A draft notice lists the sections not yet approved. Database identifiers, scores, and validator details are never exported; they stay in the application.

The organizers expect "a solid draft, 4 to 6 pages, sourced, honest about what is missing". The export follows that:

- **Length.** Each section has a word budget (about 1,300 words in total). The validator sends a section that exceeds its budget by more than 25 % back for one shorter version. Measured on AO-2026-001, 002 and 005: 4.7 to 5.0 pages, summary included (6.5 to 7 pages before).
- **First-page summary** ("Synthèse de l'analyse"), built only from what the agents found:
  - the Go / No-Go decision in one sentence;
  - the blockers, with their page in the tender;
  - what the team must complete (the section markers, without brackets);
  - the actions before submission: dated attestations to renew ("attestation CNSS expirée le 24/04/2026, à renouveler avant la date limite du 04/11/2026"), certificates to attach, completion certificates to request from clients, the sworn statement to sign.
- **Explicit gaps.** A marker says exactly what is missing ("aucune référence dans le secteur santé, 2 références exigées"). A duration or quantity taken from the tender ("28 jours", "37 unités") is a commitment, never a missing item: the validator refuses it.
- **Draft and final are two separate files.**
  - "Télécharger le brouillon" always renders the current state, marked "Document de travail" (or, after a validation, "Brouillon : état actuel… La version finale n° N, validée le …, est téléchargeable séparément").
  - "Valider le mémoire final" is refused until every section is approved, the compliance review is up to date and no blocking point is open. When it succeeds, the Word file is rendered once without the notice and **frozen** in `proposal_final_versions` (v1, v2, …).
  - "Version finale n° N — validée le …" downloads that frozen file (`GET /tenders/:id/proposal/final.docx`). Editing a section afterwards changes the draft only; validating again creates the next version.
- **Sources.** A compact appendix lists, per section, the references, CVs and past proposals cited.

## How to test locally

```powershell
pnpm dev:api
pnpm dev:worker
```

Qualify a tender until it is Go, open the **Mémoire technique** tab, and click **Générer le mémoire technique**.
