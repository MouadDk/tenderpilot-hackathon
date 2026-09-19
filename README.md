# TenderPilot

TenderPilot is an agentic SaaS assistant for Moroccan SMEs responding to public tenders. It turns a tender PDF into a traceable compliance review, an evidence-based go/no-go recommendation, and an editable technical proposal draft.

The project is being built for the Numeos Technology x ESISA Hackathon 2026. The goal is to reduce three to five days of manual tender analysis to a reviewable first draft produced in minutes.

## What the product must do

1. Accept a real tender PDF from the web interface.
2. Extract every requirement and classify it as mandatory, optional, or disqualifying.
3. Preserve the source page for every extracted requirement and open it in one click.
4. Compare the tender with the company profile, documents, references, and team.
5. Produce an explained go/no-go recommendation with blockers shown first.
6. Generate a structured technical proposal using only supported company evidence.
7. Let a human approve or edit each section and preserve those corrections.
8. Export the reviewed proposal to DOCX or PDF.
9. Report unreadable or missing pages clearly instead of inventing content.

## Core workflow

```mermaid
flowchart LR
    A[Upload tender PDF] --> B[Extract text and OCR]
    B --> C[Extractor agent]
    C --> D[Qualifier agent]
    D -->|No-go| E[Blockers and evidence]
    D -->|Go or review| F[Writer agent]
    F --> G[Compliance agent]
    G -->|Revision needed| F
    G --> H[Human section review]
    H --> I[DOCX or PDF export]
```

The application must use separate agent responsibilities. A single prompt that generates the whole result does not meet the challenge requirements.

| Component | Responsibility |
| --- | --- |
| Extractor | Parse text and OCR output into structured, page-linked requirements. |
| Qualifier | Match requirements to company evidence and calculate the go/no-go decision. |
| Writer | Draft each proposal section using verified references and past material. |
| Compliance | Check completeness, citations, contradictions, and unsupported claims. |
| Orchestrator | Manage state, retries, checkpoints, revision loops, and human escalation. |

## Proposed architecture

- **Web:** React 18, JavaScript, and Vite
- **API:** Node.js 20, JavaScript, and Fastify
- **Agent orchestration:** LangGraph
- **Database:** PostgreSQL 16 with pgvector
- **Queue and cache:** Redis 7 and BullMQ; OCR results are cached in Redis per document page (file hash + page), so rereading a scanned PDF takes seconds instead of minutes
- **Document processing:** PDF.js extraction, PaddleOCR primary OCR, and Tesseract fallback
- **LLM:** OpenAI-compatible Numeos endpoint, configured through environment variables
- **Export:** DOCX first, with optional PDF generation
- **Runtime:** Docker Compose: PostgreSQL, Redis, PaddleOCR, API, worker, nginx web, and a one-shot data setup (`docker compose up --build`)

The suggested monorepo layout is:

```text
apps/
  web/                 React interface
  api/                 Fastify HTTP API
  worker/              OCR and background jobs
packages/
  contracts/           Shared Zod schemas and JavaScript contracts
  agents/              Agent nodes, prompts, tools, and graph state
  document-processing/ PDF extraction, OCR, chunking, and page coordinates
  database/            Schema, migrations, repositories, and seed scripts
docs/
  LIVRABLE_COMPREHENSION_METIER.md  Livrable métier : problème, utilisateur, périmètre
  GETTING_STARTED.md                Implementation plan and working conventions
  WORKFLOW_DIAGRAMS.md              Process and agent workflow diagrams
  GIT_WORKFLOW.md                   Branch, commit, and release conventions
```

## Documentation & Livrables

- 📄 **Rapport de cadrage et d'architecture** : [source Markdown](docs/LIVRABLE_COMPREHENSION_METIER.md) · [version PDF](docs/LIVRABLE_COMPREHENSION_METIER.pdf) — problématique, exigences EX-01 à EX-07, architecture agentique, choix techniques, preuves du checkpoint et feuille de route.
- 🛠️ **[Guide de Démarrage](docs/GETTING_STARTED.md)** : Instructions d'installation, feuille de route des jalons et commandes utiles.
- 📐 **[Diagrammes d'Architecture et Workflows](docs/WORKFLOW_DIAGRAMS.md)** : Schémas des flux de données, pipeline OCR dual et boucles agentiques LangGraph.
- 🤖 **[Workflow AI Phase A](docs/AI_PHASE_A_WORKFLOW.md)** : Flux simple de l'extraction des exigences, rôle de chaque composant et responsabilités des cinq agents.
- 🔎 **[Workflow AI Phase B1](docs/AI_PHASE_B1_RAG_WORKFLOW.md)** : Transformation des données entreprise en preuves recherchables avec embeddings, pgvector, cache et provenance.
- ✅ **[Workflow AI Phase B2](docs/AI_PHASE_B2_QUALIFIER_WORKFLOW.md)** : Qualification hybride, règles déterministes, preuves GPT-5.5 et décision Go / No-Go testable.
- ✍️ **[Workflow AI Phase C](docs/AI_PHASE_C_WRITER_WORKFLOW.md)** : Rédaction du mémoire technique section par section, validateur anti-invention, revue humaine et export DOCX.
- 🛡️ **[Workflow AI Phase D](docs/AI_PHASE_D_COMPLIANCE_WORKFLOW.md)** : Revue de conformité, boucle de correction Writer–Compliance et validation finale refusée tant qu'un point bloquant reste ouvert.
- 🧭 **[Workflow AI Phase E](docs/AI_PHASE_E_ORCHESTRATOR_WORKFLOW.md)** : Orchestrator LangGraph : un clic lance tous les agents, reprise après panne via checkpoints Postgres, escalade humaine au No-Go.
- 📘 **[Comment fonctionne TenderPilot](docs/HOW_TENDERPILOT_WORKS.md)** : ce que chaque agent voit, fait, et qui le vérifie, en diagrammes.
- 🌿 **[Conventions Git](docs/GIT_WORKFLOW.md)** : Stratégie de branches, préfixes de commit et versionnage.

## Getting started

The repository contains the project definition, shared contracts, local infrastructure, and the initial API, web, worker, database, document-processing, and agents package scaffolds. Continue with the detailed guide in [`docs/GETTING_STARTED.md`](docs/GETTING_STARTED.md).

Use [`docs/GIT_WORKFLOW.md`](docs/GIT_WORKFLOW.md) for professional branches, commit prefixes, issue references, pull requests, and release tags.

Use [`docs/WORKFLOW_DIAGRAMS.md`](docs/WORKFLOW_DIAGRAMS.md) to understand each processing stage and the complete agent workflow.

### Quick start with Docker (one command)

Prerequisites: Git, Docker Desktop with Docker Compose, and the Numeos and Azure OpenAI credentials.

1. Create the environment file and fill in `LLM_URL`, `LLM_API_KEY`, and the `AZURE_OPENAI_*` values:

   ```bash
   cp .env.example .env
   ```

   On PowerShell: `Copy-Item .env.example .env`. Never commit `.env`: an exposed API key is eliminatory in the challenge.

2. Nothing to copy: the fictional company data from the organizer dataset (profile, references, CVs, attestations, past proposals) is versioned in `data/organizer/dataset/` and imported by the `setup` service. Without `.env`, everything still starts and the app names the missing variable.

3. Start everything:

   ```bash
   docker compose up --build
   ```

4. Open `http://localhost:5173`.

Compose starts seven services: `postgres`, `redis`, `ocr` (PaddleOCR), `api`, `worker`, `web` (nginx), and a one-shot `setup` job. The API applies the database migrations; `setup` then imports the company dataset and indexes it for RAG, reusing unchanged embeddings on later starts. The first start builds the images and downloads the OCR models, which can take several minutes. Data persists in Docker volumes and in `./data` (uploads, page images, Tesseract language data).

Useful commands: `pnpm app:logs` follows the application logs, `docker compose ps` shows service health, and `docker compose down` stops everything.

### Development mode

Prerequisites: Node.js 20+ and Corepack, in addition to the above. Start only the infrastructure in Docker and run the applications with hot reload:

```bash
pnpm install
pnpm infra:up
pnpm db:seed
pnpm rag:index
```

Then, in three terminals:

```powershell
pnpm dev:api
pnpm dev:worker
pnpm dev:web
```

Stop the `api`, `worker`, and `web` containers first if they are running, because they use the same ports (3000 and 5173). `db:seed` imports the structured source data; `rag:index` creates attributable chunks, embeds only new or changed content, and stores the vectors in pgvector.

Local PostgreSQL connection details:

| Setting | Value |
| --- | --- |
| Host | `localhost` |
| Port | `5432` |
| Database | `tenderpilot` |
| Username | `tenderpilot` |
| Password | `change-me-locally` |

These development credentials live in the ignored `.env` file and may be changed there.

## Definition of done for the MVP

A build is demo-ready when a jury member can clone the repository, copy `.env.example` to `.env`, add the provided LLM credentials, run `docker compose up`, and complete this flow:

- upload an unseen text-based or scanned tender;
- inspect extracted requirements with clickable page citations;
- see an explained eligibility result and blockers;
- generate a proposal grounded in real company references;
- edit and approve individual sections;
- run the compliance review;
- export the approved draft;
- see a clear warning for unreadable or incomplete input.

## Reliability rules

- Every tender requirement must retain `documentId`, `pageNumber`, and the supporting excerpt.
- Every company claim must point to a profile field, document, reference ID, or CV ID.
- Missing evidence must produce `unknown` or `needs_review`, never an invented match.
- Deterministic checks such as dates, counts, amounts, certifications, and team size belong in code.
- LLM output must be schema-validated before it is persisted or shown.
- OCR results are cached in Redis by document hash and page; only clean results are cached, so a page read while an OCR engine was down is read again.
- Human edits are authoritative and must survive later agent runs.

## Evaluation priorities

| Criterion | Weight |
| --- | ---: |
| Agent depth and revision loop | 30% |
| Working product on unseen cases | 25% |
| Reliability, traceability, and human review | 20% |
| Technical quality and reproducibility | 15% |
| Pitch and two-minute video | 10% |

Build traceability first. A simple interface with trustworthy evidence is more valuable than a polished interface with unverifiable answers.

## Data

Only the fictional company part of the organizer dataset is versioned (the dataset README states « Aucune donnée réelle »): `profil-entreprise.json`, `references.csv`, `equipe.csv`, `attestations/` and `offres-passees/`. The ten tenders, the cahier des charges and any `_jury/` folder are not in Git; upload tenders through the UI. Do not hard-code the expected decisions for the ten sample tenders—the jury will test unseen documents.

## Current status

- [x] Challenge and dataset analysed
- [x] Product scope and business deliverable documented (`docs/LIVRABLE_COMPREHENSION_METIER.md`)
- [x] JavaScript workspace and shared Zod contracts (`@tenderpilot/contracts`)
- [x] Application monorepo scaffold (`web`, `api`, `worker`, `database`, `document-processing`, `agents`)
- [x] PDF extraction and dual-engine OCR pipeline (PaddleOCR + Tesseract fallback with quality scoring)
- [x] All 10 supplied tender PDFs verified end to end (64 pages: 56 native text, 8 OCR)
- [x] Side-by-side synchronized PDF viewer & extracted text mirror inspection
- [x] Company source data dynamically imported into PostgreSQL (`pnpm db:seed`)
- [x] Company profile, documents, references, and team chunked, embedded, and indexed with pgvector for RAG (Milestone 2, Phase B1)
- [x] GPT-4.1 structured requirements extraction with verified page citations (Milestone 2, Phase A)
- [x] Hybrid Qualifier and explained go/no-go with deterministic blocker detection (Milestone 2, Phase B2)
- [x] Proposal generation and human review workflow (Milestone 3)
- [x] DOCX export of the reviewed proposal (Milestone 3)
- [x] Compliance agent, Writer–Compliance revision loop, and final validation gate (Milestone 3)
- [x] Orchestrator: one-click LangGraph pipeline with retries, Postgres checkpoints, and human escalation (Milestone 3)
- [x] Docker-based end-to-end production demo: `docker compose up --build` (Milestone 4)
