# AI Phase A — Requirement Extraction Workflow

## What Phase A achieves

Phase A turns the text already extracted from a tender PDF into a structured list of requirements. Every requirement must keep an exact quotation and its page number. The application can therefore show **what the AI understood** beside **where it found the information**.

Phase A activates the first of the five planned agents: the **Extractor**. The other agents will consume its validated output in later phases.

## How information moves

```mermaid
flowchart LR
    U[User clicks Extract requirements] --> API[Fastify API]
    API --> Q[Redis / BullMQ analysis queue]
    Q --> W[Background worker]
    W --> DBP[(PostgreSQL tender_pages)]
    DBP --> EX[Extractor agent / GPT-4.1]
    EX --> Z[Zod structured-output validation]
    Z --> C{Exact quotation exists on page?}
    C -->|No| R[Retry once with correction feedback]
    R --> EX
    C -->|Yes| DBR[(PostgreSQL requirements)]
    C -->|Still invalid| NR[needs_review warning]
    DBR --> API2[Analysis API]
    NR --> API2
    API2 --> UI[Requirements matrix]
    UI --> P[Open cited PDF page]
```

### A concrete example

1. Page 3 contains: `Le chiffre d'affaires annuel doit dépasser 2 000 000 MAD.`
2. GPT-4.1 proposes a financial, mandatory requirement.
3. Zod checks that the response has the required fields and valid values.
4. The citation validator checks that the quoted excerpt really occurs on page 3.
5. PostgreSQL stores the requirement only after that check passes.
6. The interface displays the row. Clicking **Page 3** opens the extracted text and original PDF at page 3.

An invented quotation is rejected. The agent receives the rejected quotation and tries once more. If the corrected quotation still cannot be found, it is not stored as an accepted requirement and the run is marked `needs_review`.

## Work of each component

| Component | Its job | Information received | Information produced |
|---|---|---|---|
| React interface | Starts analysis and presents review results | Tender status, pages, analysis run, requirements | User analysis request and selected source page |
| Fastify API | Validates the request and exposes results | Tender ID | Queue job or stored analysis result |
| Redis + BullMQ | Holds background work without blocking the API | Tender ID | A job for the worker |
| Background worker | Coordinates one complete extraction run | Queue job and database pages | Run status, accepted requirements, warnings |
| PostgreSQL `tender_pages` | Keeps the reliable page-level source text | Native PDF text or OCR output | Ordered pages for the Extractor |
| Extractor agent | Finds explicit obligations, conditions, deadlines, and evaluation criteria | Small batches of numbered pages | Structured requirement candidates |
| GPT-4.1 | Performs high-volume structured reading | Extractor instructions and page text | JSON matching the requested schema |
| Zod | Rejects malformed model output | GPT-4.1 JSON | Valid field types and allowed categories/states |
| Citation validator | Prevents unsupported requirements | Candidate quotation and original page text | Accepted candidates or correction feedback |
| PostgreSQL `requirements` | Stores only accepted, traceable requirements | Validated requirements | Stable input for later agents and the UI |
| PostgreSQL `llm_runs` | Keeps the audit trail for each run | Model, prompt version, pages, output, warnings | Status and diagnostic history |

## The five planned agents

```mermaid
flowchart LR
    P[Tender pages] --> A1[1. Extractor]
    A1 --> R[Validated requirements]
    KB[Company knowledge base] --> A2[2. Qualifier]
    R --> A2
    A2 --> Q[Qualification and evidence matches]
    Q --> A3[3. Writer]
    A3 --> PR[Proposal draft]
    PR --> A4[4. Compliance]
    R --> A4
    A4 --> CF[Compliance findings]
    CF --> A5[5. Orchestrator]
    Q --> A5
    PR --> A5
    A5 --> OUT[Final review package]
```

| Agent | Model role | Responsibility |
|---|---|---|
| 1. Extractor — Phase A | GPT-4.1 | Reads every tender page and creates cited requirements. |
| 2. Qualifier — later phase | GPT-5.5 + embeddings/RAG | Finds company evidence for every requirement and decides `go`, `no_go`, or `needs_review`. |
| 3. Writer — later phase | GPT-5.5, with GPT-4.1 for routine drafting where useful | Drafts proposal sections from verified tender facts and company evidence. |
| 4. Compliance — later phase | GPT-5.5 | Checks the proposal against every requirement and reports missing or contradictory content. |
| 5. Orchestrator — later phase | Deterministic workflow with model-assisted decisions | Runs the agents in order, stops unsafe transitions, and returns the complete result to a human reviewer. |

The **embeddings model** is not another agent. It converts company content into 512-number vectors so the Qualifier can retrieve the most relevant references, team members, and attestations. GPT-5.5 then reasons over those retrieved sources. GPT-4.1 handles the repetitive, page-by-page extraction in Phase A.

## Phase A states

| State | Meaning |
|---|---|
| `queued` | Redis is waiting to give the job to a worker. |
| `running` | The worker and GPT-4.1 are processing the pages. |
| `completed` | All returned citations passed validation. |
| `needs_review` | Some candidates still had invalid citations after one retry. Valid candidates remain available. |
| `failed` | A service or model call failed; the run records the error and may be started again. |

## How to use it locally

1. Start the infrastructure with `pnpm infra:up`.
2. Apply migrations with `pnpm db:migrate`.
3. Start the API with `pnpm dev:api`.
4. Start the worker with `pnpm dev:worker`.
5. Start the interface with `pnpm dev:web`.
6. Select a tender whose status is `ready` or `needs_review`.
7. Click **Extract requirements**.
8. Open the **Requirements** tab, review every citation, and use its page button to compare it with the source.

The API keys stay only in `.env`. The application never sends them to the browser and Git ignores that file.

## OCR corrections and exact source highlighting

Yellow text below a requirement is a review note generated when the Extractor recognizes a probable OCR error. The gray quotation remains the raw OCR result so the application never presents an automatic guess as if it were the original document.

When a reviewer clicks a requirement's source:

1. TenderPilot opens the cited page.
2. For scanned PDFs, it switches to the rendered OCR scan and highlights the detected source lines using PaddleOCR coordinates.
3. It also highlights the exact passage in extracted text as a fallback and for easier copying.
4. For native PDFs, it opens the correct PDF page and passes the citation to the PDF viewer's search parameter while keeping the extracted-text highlight visible.

If OCR text is wrong, use **Correct OCR** on the page inspection screen. Saving a correction:

- preserves the previous OCR text in `tender_page_revisions`;
- saves the human-verified page text;
- removes requirements derived from the older page text;
- automatically queues a new Extractor run;
- keeps the correction attributable and reversible at the database level.

This review step is intentional for procurement documents: automatic spell correction could silently change an amount, date, certificate name, or eligibility condition.
