# AI Phase B2 — Qualifier and Go / No-Go

## Goal

The Qualifier compares every tender requirement produced by the Extractor with verified company data. It returns one explicit state per requirement—`satisfied`, `not_satisfied`, `unknown`, or `needs_review`—and then calculates an explained `go`, `no_go`, or `needs_review` decision.

## Information flow

```mermaid
flowchart LR
    A[Extractor requirements] --> B[Qualifier]
    C[Company structured data] --> D[Deterministic rules]
    E[Company pgvector index] --> F[Hybrid evidence search]
    B --> D
    B --> F
    F --> G[GPT-5.5 semantic judgement]
    D --> H[EvidenceMatch per requirement]
    G --> H
    H --> I[Decision engine]
    I --> J[(Qualification + evidence in PostgreSQL)]
    J --> K[Go / No-Go compliance matrix]
```

## Who does what

| Component | Responsibility |
| --- | --- |
| JavaScript rules | Calculate dates, document validity, revenue averages, employee thresholds, reference counts, sectors, recency, completion certificates, and simple team constraints. |
| pgvector retrieval | Find the most relevant profile, document, reference, team, and past-proposal passages for semantic requirements. |
| GPT-5.5 | Judge only the supplied passages for technical similarity and ambiguous capability requirements. It cannot cite a source outside the retrieved allow-list. |
| Decision engine | Classify each requirement by nature, decide eligibility from eliminatory eligibility checks, and calculate separate eligibility and submission-readiness scores. |
| PostgreSQL | Keep the qualification run, final decision, every evidence match, source IDs, reasons, confidence, warnings, and assumptions. |
| React compliance matrix | Show blockers first, both scores, pending actions, rule/model counts, company sources, confidence, and a link to the exact tender page. |

## Safety and reliability rules

- Deterministic calculations take precedence over model judgment.
- GPT-5.5 can only return source IDs that were supplied by retrieval; unknown IDs are discarded.
- A `satisfied` model result without an allowed source is automatically changed to `unknown`.
- Missing evidence is never converted into a pass.
- Only a proven failure of an eliminatory **eligibility** requirement forces `no_go`.
- An uncertain eliminatory eligibility check produces `needs_review`.
- Submission documents, signatures, and contractual commitments create action items. They lower readiness but do not turn an eligible opportunity into a false `no_go`.
- A declaration on honour is generated, dated, signed, and attached for submission; its absence from the company knowledge base is not an eligibility failure.
- Document dates are evaluated as an interval: `issuedAt <= tender deadline <= expiresAt`. Composite document requirements validate every listed company document.
- Re-running the Extractor or correcting OCR invalidates the previous qualification.
- Contractual commitments and documents still to be prepared remain visible as actions until a human confirms them.

## API

| Endpoint | Purpose |
| --- | --- |
| `POST /tenders/:id/qualify` | Queue the Qualifier for a tender whose requirements already exist. |
| `GET /tenders/:id/qualification` | Return queue state, run audit, requirements, decision, blockers, and evidence matches. |

## Automated verification

Run all syntax/build checks and tests:

```powershell
pnpm check
pnpm test
```

The focused tests cover:

- tender deadline extraction;
- three-year revenue average against a MAD threshold;
- expired CNSS evidence forcing an eliminatory blocker;
- reference counts filtered by sector, recency, and completion certificate;
- composite administrative dossiers requiring every listed document;
- absent named certifications;
- qualification queue and result API contracts.

## Manual end-to-end test

Start the infrastructure and the three application processes:

```powershell
pnpm infra:up
pnpm dev:api
pnpm dev:worker
pnpm dev:web
```

Then open `http://localhost:5173`:

1. Select a tender that already has extracted requirements.
2. Open **Requirements** and verify the requirements and page citations.
3. Click **Run Go / No-Go**.
4. Wait until the status changes from queued/running to a decision.
5. Confirm the banner displays the decision, eligibility score, and readiness score.
6. Confirm every row has a status, nature, reason, confidence, action badge when needed, and company source IDs when evidence exists.
7. Click **Tender page N** and verify the original cited passage opens.

### Known trap test

Use `AO-2026-004.pdf`. Its deadline is `2026-11-10`, while the company CNSS certificate expires on `2026-04-24` and its tax certificate expires on `2026-08-18`.

Expected result:

- decision: `NO_GO`;
- CNSS: `not_satisfied`, with `DOC-ATTESTATION-CNSS`;
- tax certificate: `not_satisfied`, with `DOC-ATTESTATION-FISCALE`;
- the reasons must show the document expiry date and tender deadline;
- both eliminatory requirement IDs must appear among the blockers.

Do not assert an exact overall score for future datasets because the score changes when requirements or company evidence change. Assert the blocker statuses and cited values instead.
