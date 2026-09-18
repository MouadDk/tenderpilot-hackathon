# Getting started with TenderPilot

This guide turns the challenge into an implementation sequence. Keep each milestone demonstrable and commit after every working vertical slice.

## 1. Establish the contracts first

**Status: complete.** The JavaScript workspace and shared Zod contracts are implemented in `packages/contracts`, with JSDoc types and validation tests.

Create a JavaScript workspace and define shared Zod schemas before writing prompts. Use ES modules and JSDoc where editor assistance improves clarity. Recommended entities:

- `CompanyProfile`, `CompanyDocument`, `ReferenceProject`, and `TeamMember`
- `Tender`, `TenderPage`, and `ExtractionRun`
- `Requirement` with category, severity, source page, source excerpt, and confidence
- `EvidenceMatch` with status, internal source, reason, and confidence
- `Qualification` with decision, eligibility score, readiness score, blockers, actions, warnings, and assumptions
- `Proposal`, `ProposalSection`, `HumanRevision`, and `ComplianceFinding`

Use explicit states such as `satisfied`, `not_satisfied`, `unknown`, and `needs_review`. Do not collapse missing evidence into a pass or failure.

## 2. Scaffold the monorepo

**Status: complete.** The pnpm workspace, root JavaScript configuration, shared packages (`contracts`, `database`, `document-processing`, `agents`), and application skeletons (`web`, `api`, `worker`) are scaffolded and ready for the Step 3 vertical slice.

The completed workspace contains:

```text
apps/api                    Fastify application and API liveness route
apps/web                    React and Vite application shell
apps/worker                 Background worker entry point
packages/contracts          Shared Zod schemas
packages/database           PostgreSQL connection package
packages/document-processing SHA-256 document utilities
packages/agents             Shared orchestrator-state skeleton
```

Verify the scaffold with:

```powershell
pnpm check
pnpm test
pnpm build:web
```

The packages use native ES modules and share `@tenderpilot/contracts`. The API now exposes PostgreSQL and Redis readiness through `GET /health`.

## 3. Make one vertical slice work

**Status: complete.** A user can upload a PDF in the React application; the API validates, hashes, stores, and queues it; the worker extracts page-bounded text; and PostgreSQL retains the tender, pages, and extraction history. Pages without embedded text are marked `OCR_REQUIRED` for Step 4.

Before adding every agent, implement one complete path:

1. Upload a PDF.
2. Store the original file and its hash.
3. Extract text page by page.
4. Show pages and extracted text in the interface.
5. Save the result in PostgreSQL.

Preserve the page boundary at extraction time. It is difficult to reconstruct reliable citations later.

## 4. Add OCR with honest failure handling

**Status: complete.** Pages without usable embedded text are rendered to PNG and processed locally with PP-OCRv6-tiny. Low-quality or failed primary results trigger the French and English Tesseract fallback. A deterministic quality score chooses the stronger acceptable result. The selected engine, confidence, warnings, image checksum, processor version, image reference, and both OCR attempts are persisted for review.

Detect pages with no text or implausibly little text and enqueue OCR work. Store, per page:

- extraction method (`text` or `ocr`);
- status and error message;
- extracted text;
- confidence when available;
- page image reference;
- checksum and processing version.

If a page cannot be read, continue processing other pages and show the unread page prominently. Never silently omit it.

## 5. Build the Extractor agent

Give the Extractor page-bounded text and require schema-validated output. Each requirement needs:

- a concise statement;
- `mandatory`, `optional`, or `eliminatory` classification;
- domain such as administrative, financial, reference, team, schedule, or technical;
- page number and exact supporting excerpt;
- confidence and an optional review note.

Run deterministic post-checks: valid page number, non-empty excerpt, and excerpt presence in extracted page text. Reject or flag citations that fail validation.

## 6. Implement qualification as evidence matching

**Status: complete.** Phase B2 combines deterministic financial, date, document, reference, employee, and team checks with pgvector retrieval and constrained GPT-5.5 judgments. Eligibility is separated from preparation readiness: only failed eliminatory eligibility criteria block the opportunity, while documents to prepare and contractual commitments remain visible action items. Results, both scores, blockers, actions, assumptions, source IDs, and the final Go / No-Go decision are persisted and displayed in the compliance matrix.

Match structured requirements against structured company data. Use ordinary code for numeric and date checks; use retrieval and the LLM for semantic similarity.

Examples:

- average revenue greater than a threshold: deterministic calculation;
- certificate present and valid on the submission date: deterministic date check;
- number of relevant references with completion attestations: filtered count plus semantic similarity;
- minimum team composition and experience: deterministic assignment or constraint check;
- similarity of past project scope: retrieval-assisted judgement with visible evidence.

An unmet eliminatory requirement must force `no_go`. Uncertain evidence should force `needs_review`, with the missing information named.

## 7. Add proposal drafting and review

Generate one section at a time. Feed the Writer only relevant tender requirements, approved internal evidence, past proposal fragments, and existing human corrections.

Each generated claim should carry internal provenance even if the exported prose hides technical IDs. The review interface should support:

- accept;
- edit and save;
- regenerate with feedback;
- mark as requiring human content;
- view supporting company and tender sources.

Never overwrite a human-edited section automatically.

## 8. Close the loop with Compliance

The Compliance agent should check:

- all mandatory requirements are addressed;
- every factual claim has company evidence;
- no disqualifying blocker is hidden;
- required administrative documents are present and valid;
- staffing and reference counts are accurate;
- unreadable pages and assumptions are disclosed;
- the proposal follows the tender structure and evaluation criteria.

Return structured findings with severity and target section. The orchestrator may return repairable findings to the Writer. Unsupported claims and missing evidence should require human review.

## 9. Containerise early

**Status: in progress.** Docker Compose, PostgreSQL 16 with pgvector, Redis 7, the PaddleOCR CPU service, persistent volumes, and container health checks are complete. The `web`, `api`, and `worker` now run locally; their production container definitions remain to be added.

Create the five services expected by the brief:

- `web`
- `api`
- `worker`
- `postgres`
- `redis`

Start the local infrastructure from the repository root:

```powershell
Copy-Item .env.example .env
pnpm infra:up
pnpm infra:status
```
PostgreSQL includes the `pgvector` extension used for semantic search. Redis stores short-lived queues and job state for background work such as OCR and proposal generation. Their data remains in Docker volumes when the containers stop. Run `pnpm infra:down` to stop them.

PaddleOCR is the primary local OCR engine. Tesseract.js runs inside the worker as a second engine when the primary result fails or does not meet the quality threshold. Both engines are free and run without an external OCR API key.

Add health checks and wait for dependencies rather than relying on startup timing. Test from a clean clone before the demo.

## 10. Suggested milestone plan

### Milestone 1 — Traceable ingestion & Company Source Data (Complete ✓)

- [x] Monorepo and Docker Compose start successfully (PostgreSQL 16 with pgvector, Redis 7, local PaddleOCR CPU service).
- [x] Upload, storage, page-bounded text extraction, hybrid OCR (PaddleOCR + Tesseract fallback), and side-by-side synchronized PDF/text viewer work.
- [x] All 10 supplied tender PDFs complete ingestion: 56 native-text pages and 8 OCR pages, with every tender in `ready` state.
- [x] Company data imported from the supplied files under `data/organizer/dataset/` (`pnpm db:seed`):
  - Company profile (ATLAS DIGITAL SERVICES SARL, ICE: `001987654000073`).
  - 4 official attestations with dynamic date extraction & expiration detection (CNSS, Fiscale, RC, Assurance RC Pro).
  - 2 past technical proposals stored as source text; chunking and embedding for RAG are part of Milestone 2.
  - 24 verified project references.
  - 14 team members with qualifications and certifications.
- [x] REST API endpoints exposed for company knowledge (`GET /company`, `/company/profile`, `/company/documents`, `/company/references`, `/company/team`).

### Milestone 2 — Decision support (Go / No-Go & Compliance Matrix) (Complete ✓)

- [x] Extractor agent: parses tender pages with GPT-4.1 into structured requirements, retries invalid citations once, and deterministically verifies every accepted quotation against its source page.
- [x] Analysis queue, audit runs, PostgreSQL requirement storage, API endpoints, and interactive requirements matrix with source-page navigation.
- [x] OCR line-coordinate highlighting and audited human correction flow with automatic requirement reanalysis.
- [x] Phase B1 company RAG: 47 attributable chunks indexed with `embedder-small-3` (512 dimensions), pgvector search, lexical boost, content-hash caching, API endpoints, and a search explorer in the web interface.
- [x] Qualifier agent: matches requirements against company evidence, calculates financial & date rules, flags blockers (e.g. expired CNSS attestation).
- [x] Go/No-Go decision engine and interactive compliance matrix in UI with 1-click tender citation navigation and company source IDs.

### Milestone 3 — Proposal workflow

- [ ] Writer produces section drafts using real references.
- [ ] Human corrections persist.
- [ ] Compliance returns findings and triggers revisions.
- [ ] DOCX export works.

### Milestone 4 — Demo hardening

- [ ] Scanned, incomplete, and unreadable inputs are handled.
- [ ] Retries, timeouts, caching, and job progress are visible.
- [ ] A clean clone starts with one Docker Compose command.
- [ ] The two-minute demo is rehearsed with one go and one no-go example.

## Daily working habits

- Start from a user-visible slice, then add depth.
- Keep prompts versioned beside their output schemas.
- Save raw model responses only for debugging and redact secrets.
- Write focused tests for deterministic eligibility rules and citation validation.
- Use feature branches and small commits with descriptive messages.
- Keep a short decision log in `docs/decisions/` when architecture changes.
- Never commit `.env`, keys, uploaded tenders, generated proposals, or production data.

## Implementation Tasks Status

1. [x] Create the pnpm workspace and shared JavaScript and Zod contracts.
2. [x] Add Docker Compose with healthy PostgreSQL and Redis services.
3. [x] Scaffold the Fastify API, React application, worker, and shared packages.
4. [x] Extend `GET /health` with PostgreSQL and Redis readiness and add `POST /tenders`.
5. [x] Create the React upload screen and processing-status view.
6. [x] Store uploaded PDFs under ignored `data/uploads/` paths.
7. [x] Queue extraction work and persist `ExtractionRun` records.
8. [x] Extract text page by page and persist `TenderPage` records.
9. [x] Add PaddleOCR with Tesseract fallback and test both supplied scanned tenders.
10. [x] Render the original PDF beside extracted requirements with synchronized 1-to-1 mirror inspection.
11. [x] Dynamically seed company source data from `data/organizer/dataset/` into PostgreSQL (`pnpm db:seed`).
12. [x] Build Extractor Agent with deterministic citation validation against page text.
13. [x] Build Qualifier Agent with company evidence matching and blocker detection (Go/No-Go).
14. [x] Integrate Requirements Compliance Matrix & Go/No-Go banner into the web interface.

Once these tasks work, the project has a stable foundation for the agent graph.
