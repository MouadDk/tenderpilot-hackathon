# AI Phase D — Compliance Workflow

## What Phase D achieves

The Compliance agent re-reads the written proposal against the tender, the qualification, and the company evidence. It repairs what the Writer can repair, reports the rest as findings, and **refuses to validate the proposal while a blocking finding is open**, as the brief requires: « relit le livrable contre la checklist et refuse de valider si une pièce manque ».

Every check is derived from the requirements of the tender under review and from the company data. Nothing is written for a specific PDF, so the same rules apply to an unseen tender.

## How information moves

```mermaid
flowchart TD
    P[(Proposal sections)] --> R[Deterministic rules]
    Q[(Requirements, qualification)] --> R
    C[(Profile, references, CVs, documents)] --> R
    T[(Tender pages)] --> R
    P --> M[GPT-5.5 semantic review per section]
    R --> F{Repairable findings on agent sections?}
    M --> V[Keep only findings that quote the section verbatim] --> F
    F -->|yes, round < 2| W[Writer regenerates the section with the findings as instruction]
    W --> R
    F -->|no or round limit| S[(compliance_findings)]
    S --> G{Gate: all sections approved, review up to date, no open error or blocker}
    G -->|refused| H[Human: edit, resolve, or accept the risk with a reason]
    H --> G
    G -->|accepted| A[Proposal validated: final DOCX without draft notice]
```

## Checks

| Code | Severity | What it checks |
| --- | --- | --- |
| `ELIMINATORY_BLOCKER` | blocker | Every No-Go blocker stays visible in the proposal review |
| `CERTIFICATION_NOT_HELD` | blocker | A certification written in the proposal is held by the company (ISO, Qualiopi) or a team member (PMP, ITIL…) |
| `REFERENCE_FACT_MISMATCH` | error | An amount or year written next to a client belongs to that client's reference |
| `TEAM_FACT_MISMATCH` | error | Years of experience written next to initials match that CV |
| `UNSUPPORTED_NUMBER` | error | Every factual number comes from the cited sources or the tender |
| `ATTESTATION_VALIDITY_CLAIM` | error | No claim that an administrative piece is valid |
| `TEAM_SHORTFALL_HIDDEN`, `REFERENCE_SHORTFALL_HIDDEN` | error | A known gap is disclosed, never hidden behind "we meet every requirement" |
| `CONTENT_TO_COMPLETE` | error | Each remaining `[À COMPLÉTER]` marker |
| `SUBMISSION_ACTION` | error / warning | Pieces and actions before submission: attestations to renew, certificate to attach, sworn statement, provisional guarantee, deadline |
| `REQUIREMENT_NOT_ADDRESSED` | error / warning | Each mandatory or eliminatory requirement is answered by its section |
| `CONTRADICTION_WITH_TENDER`, `UNSUPPORTED_CLAIM`, `EVASIVE_ANSWER` | error / warning | GPT-5.5 review; kept only when the quoted passage exists verbatim in the section |
| `UNREADABLE_PAGES`, `OCR_PAGES` | warning / info | Pages that were not read, or read by OCR, are reported |
| `TECHNICAL_SCORE_THRESHOLD` | info | The eliminatory technical-score threshold of the scoring grid |
| `MODEL_REVIEW_UNAVAILABLE` | warning | The GPT review failed; deterministic checks still ran |

## Human decisions

- **Marquer résolu**: kept across reviews only for findings the text cannot prove fixed (for example a renewed attestation). A text problem that is still present is reopened by the next review.
- **Accepter le risque**: requires a written reason and is always kept.
- Sections edited or approved by a human are never rewritten by the automatic repair; their findings go to the human.

## API

| Endpoint | Purpose |
| --- | --- |
| `POST /tenders/:id/compliance` | Queue a review (duplicates are ignored while one is running) |
| `GET /tenders/:id/compliance` | Run, findings, and the validation gate with its reasons |
| `PATCH /compliance-findings/:id` | `{ status: "resolved" \| "accepted_risk" \| "open", note }` |
| `POST /tenders/:id/proposal/approve` | Validate the proposal, or `409` with the reasons |

## Verified in Docker

- AO-2026-004 (Go, scanned): 2 repair rounds, 9 sections corrected automatically; only real points remain (4 to complete, pieces before submission).
- AO-2026-003 (Go, never used to tune the Writer): clean review; a human edit adding "certifiés ISO 45001" and "C.Y. cumule 20 ans" is caught as a blocker and a CV mismatch, the human section is not rewritten, and validation is refused.
- AO-2026-008 (No-Go): the ISO 45001 eliminatory blocker is listed first.
- AO-2026-009: after approving sections and handling every blocking point, validation succeeds and the DOCX is exported without the draft notice.
