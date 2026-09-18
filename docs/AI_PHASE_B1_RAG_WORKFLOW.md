# AI Phase B1 — Company RAG foundation

## Goal

Phase B1 makes the company's real data searchable before the Qualifier agent is built. It converts the company profile, official documents, references, and team records into small, attributable passages. Each result always retains its source type and source ID, so a later agent can explain where its evidence came from.

This phase does **not** make the go/no-go decision. It prepares the evidence that the Qualifier will evaluate in Phase B2.

## How information moves

```mermaid
flowchart LR
    A[Company data in PostgreSQL] --> B[Deterministic chunk builder]
    B --> C[Content SHA-256]
    C --> D{New or changed?}
    D -->|Yes| E[embedder-small-3\n512 dimensions]
    D -->|No| F[Reuse stored vector]
    E --> G[(company_chunks\nPostgreSQL + pgvector)]
    F --> G
    Q[Requirement or user question] --> H[Query embedding + search terms]
    H --> I[Hybrid retrieval\nvector similarity + lexical boost]
    G --> I
    I --> J[Ranked evidence\ncontent + source ID + metadata + score]
    J --> K[Qualifier agent in Phase B2]
```

## Responsibility of each part

| Part | What it does | Why it exists |
| --- | --- | --- |
| Company repositories | Read the profile, documents, references, and team from PostgreSQL. | The source data stays dynamic and is never hard-coded into prompts. |
| Chunk builder | Converts each entity into bounded text chunks with source metadata. | The embedding model receives focused passages instead of one very large document. |
| Content hash | Creates a SHA-256 fingerprint for every chunk. | Re-indexing embeds only new or changed content, which saves time and model usage. |
| Embedding client | Sends chunks or questions to `embedder-small-3` and validates exactly 512 finite numbers. | Similar meanings can be matched even when the wording differs. |
| pgvector index | Stores and searches the 512-dimensional vectors in PostgreSQL. | Company evidence remains in the same local database and can be searched efficiently. |
| Lexical boost | Adds a small score when exact identifiers or important words occur in the passage. | Codes such as `CNSS`, `ISO`, and reference IDs should not be lost in semantic ranking. |
| Evidence result | Returns content, source type, source ID, title, metadata, and similarity. | The Qualifier can cite the exact company source behind every conclusion. |

## Indexed knowledge

The current dataset produces 47 attributable chunks:

| Source type | Chunks |
| --- | ---: |
| Company profile | 1 |
| Official documents and past proposals | 8 |
| Reference projects | 24 |
| Team members | 14 |
| **Total** | **47** |

The first index run embedded all 47 chunks. A second unchanged run embedded 0 and reused 47, which proves the content-hash cache is active.

## Commands

Import or refresh the organizer data, then index it:

```powershell
pnpm db:seed
pnpm rag:index
```

Run the application and use the **Company RAG · Phase B1** panel to inspect the index and try questions:

```powershell
pnpm dev:api
pnpm dev:web
```

Example questions:

- `Quelle est la date d'expiration de l'attestation CNSS ?`
- `Quelles références concernent le secteur de l'éducation ?`
- `Quels profils seniors sont disponibles ?`
- `L'entreprise possède-t-elle une certification ISO ?`

## API endpoints

| Endpoint | Purpose |
| --- | --- |
| `GET /company/knowledge/status` | Shows the indexed chunk count by source type. |
| `POST /company/knowledge/index` | Rebuilds changed chunks and removes stale ones. |
| `POST /company/knowledge/search` | Returns ranked, attributable evidence for a query. |

Search request example:

```json
{
  "query": "Quelles références concernent l'éducation ?",
  "limit": 6,
  "sourceTypes": ["reference"]
}
```

## Reliability rules

- A retrieved passage is evidence for review, not automatic proof that a requirement is satisfied.
- Every result keeps its source type, source ID, title, chunk number, and metadata.
- Missing evidence must remain `unknown` or `needs_review` in the Qualifier.
- Dates, amounts, counts, validity periods, and eliminatory rules will be calculated in ordinary JavaScript during Phase B2.
- Embedding dimensions and values are validated before database storage or search.

## Phase B2 hand-off

The Qualifier will receive one structured tender requirement at a time. It will retrieve a small set of company passages, apply deterministic checks where possible, and produce an `EvidenceMatch`. After every requirement is evaluated, the decision engine will calculate `go`, `no_go`, or `needs_review`, with blockers, warnings, assumptions, and direct source links.
