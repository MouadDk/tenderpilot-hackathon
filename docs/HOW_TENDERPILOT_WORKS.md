# How TenderPilot works — information flow, agent by agent

This document follows one tender from upload to the exported proposal. For each step it shows **what goes in**, **what the AI sees**, **what the AI does**, and **what the code checks afterwards**.

> One rule applies everywhere: **the AI reads and writes, the code decides and verifies.** Every number, date, certification, and decision that matters is checked in code. The AI is never trusted without a verification step.

---

## 0. The whole journey on one page

```mermaid
flowchart TD
    U["👤 User uploads a tender PDF"] --> I["1. Ingestion + OCR<br/>(code, no AI)"]
    I --> E["2. EXTRACTOR agent<br/>GPT-4.1"]
    E --> Q["3. QUALIFIER agent<br/>rules + GPT-5.5 + RAG"]
    K[("Company knowledge<br/>profile · references · CVs<br/>attestations · past proposals")] --> Q
    Q --> D{"Go / No-Go"}
    D -->|"No-Go"| NG["Blockers shown first<br/>(the user may still write, after confirming)"]
    D -->|"Go"| W["4. WRITER agent<br/>GPT-4.1"]
    NG -.->|"confirmed"| W
    K --> W
    W --> H["5. 👤 Human review<br/>edit · approve · regenerate"]
    H --> C["6. COMPLIANCE agent<br/>rules + GPT-5.5"]
    C -->|"repairable problem<br/>(max 2 rounds)"| W
    C --> G{"Validation gate"}
    G -->|"refused, with reasons"| H
    G -->|"accepted"| X["7. DOCX export<br/>final version"]
```

| Step | Who works | Model | Output |
| --- | --- | --- | --- |
| 1. Ingestion + OCR | Code | PaddleOCR / Tesseract (not an LLM) | One text per page, with its page number |
| 2. Extractor | Agent | GPT-4.1 | Requirements, each with page + exact quotation |
| 3. Qualifier | Agent | Rules in code + GPT-5.5 + embeddings | Go / No-Go, blockers, evidence per requirement |
| 4. Writer | Agent | GPT-4.1 | 7 proposal sections, each claim linked to a source |
| 5. Review | Human | — | Edits, approvals, instructions |
| 6. Compliance | Agent | Rules in code + GPT-5.5 | Findings, automatic repairs, validation gate |
| 7. Export | Code | — | Word document |

---

## 1. Ingestion and OCR — turning a PDF into page texts (no AI)

```mermaid
flowchart TD
    A["PDF uploaded in the web app"] --> B{"Real PDF?<br/>%PDF signature, size ≤ 50 MB"}
    B -->|"no"| R["Rejected with a clear message"]
    B -->|"yes"| C["SHA-256 fingerprint"]
    C --> D{"Already uploaded?"}
    D -->|"yes"| E["Return the existing tender<br/>(no double work)"]
    D -->|"no"| F["File saved + job put in the Redis queue"]
    F --> G["Worker reads the PDF page by page"]
    G --> H{"Page has a text layer?<br/>(20+ characters)"}
    H -->|"yes"| T["Native text<br/>confidence 1.0"]
    H -->|"no, it is a scan"| P["Page rendered as an image"]
    P --> O1["PaddleOCR"]
    O1 --> S{"Quality score good enough?"}
    S -->|"no"| O2["Tesseract fallback"]
    S -->|"yes"| OK["OCR text + position of each line"]
    O2 --> OK2{"Best result readable?"}
    OK2 -->|"yes"| OK
    OK2 -->|"no"| UR["Page marked UNREADABLE<br/>(never invented)"]
    T --> DB[("tender_pages<br/>one row per page")]
    OK --> DB
    UR --> DB
```

- **Why page by page:** every later citation points to a page. If page numbers were lost here, traceability would be impossible.
- **Why line positions:** on scanned pages, the app can highlight the exact lines a requirement was taken from.
- **Human correction:** if the OCR misread something, a person can correct the page text. The old text is kept in history, and the Extractor runs again automatically.

---

## 2. EXTRACTOR agent — from pages to requirements

### What the AI sees and does

```mermaid
flowchart LR
    subgraph IN["What GPT-4.1 receives"]
        direction TB
        P1["3 pages at a time<br/>[PAGE 2] text…<br/>[PAGE 3] text…<br/>[PAGE 4] text…"]
        P2["Instructions:<br/>• extract every explicit obligation<br/>• copy the quotation exactly<br/>• never decide if the company complies<br/>• mark eliminatory only if the text says so"]
    end
    subgraph OUT["What GPT-4.1 returns (strict JSON)"]
        direction TB
        O1["statement (French summary)"]
        O2["category: administrative, financial,<br/>technical, reference, team, schedule…"]
        O3["severity: mandatory / optional / eliminatory"]
        O4["sourcePage + sourceExcerpt (exact copy)"]
        O5["confidence + review note if OCR is doubtful"]
    end
    IN --> AI(("GPT-4.1")) --> OUT
```

### What the code checks afterwards

```mermaid
flowchart TD
    A["GPT-4.1 output"] --> B{"Valid JSON schema?"}
    B -->|"no"| X["Run fails, error recorded"]
    B -->|"yes"| C{"Is the quotation really<br/>on the cited page?<br/>(exact text search)"}
    C -->|"yes"| OK["Accepted"]
    C -->|"no"| R["Retry once, telling GPT-4.1<br/>which quotations were wrong"]
    R --> C2{"Found now?"}
    C2 -->|"yes"| OK
    C2 -->|"no"| REJ["Rejected, never stored<br/>run marked needs_review"]
    OK --> DB[("requirements<br/>+ llm_runs audit trail")]
```

**Key point for the jury:** a requirement whose quotation cannot be found on its page is thrown away. The AI cannot invent a requirement.

---

## 3. Company knowledge — what the agents can use as proof (no agent)

```mermaid
flowchart LR
    DS["Organizer dataset<br/>profil-entreprise.json<br/>references.csv · equipe.csv<br/>attestations PDF · 2 past proposals"] --> SEED["Seed<br/>(code)"]
    SEED --> DB[("Structured tables<br/>profile · 24 references<br/>14 CVs · 6 documents")]
    DB --> CH["Cut into 47 chunks<br/>each with its source ID"]
    CH --> EMB["embedder-small-3<br/>512-number vector per chunk"]
    EMB --> VEC[("pgvector index")]
    Q["A question<br/>ex: 'références portail citoyen'"] --> S["Hybrid search:<br/>meaning similarity + keyword hits"]
    VEC --> S
    S --> RES["Most relevant chunks<br/>+ their source IDs (REF-03, CV-01…)"]
```

- **Structured tables** are used for facts: revenue, headcount, CV years, reference sector, attestation dates.
- **Vector search (RAG)** is used only for fuzzy matching: similar work, and passages of past proposals.
- The index stores **only facts** (for example issue and expiry dates), never a verdict like "valid". Validity depends on each tender's deadline.

---

## 4. QUALIFIER agent — Go or No-Go

### Step A: each requirement is routed (code)

```mermaid
flowchart TD
    R["One requirement"] --> N{"What kind of requirement?<br/>(recognised from its wording)"}
    N -->|"revenue, headcount,<br/>held certification,<br/>number of references"| E["ELIGIBILITY<br/>(participation condition)"]
    N -->|"attestation, sworn statement,<br/>guarantee, deadline"| S["SUBMISSION DOCUMENT<br/>(to prepare before submitting)"]
    N -->|"penalties, payment,<br/>confidentiality…"| C["CONTRACT COMMITMENT"]
    N -->|"team, scoring grid,<br/>methodology"| T["SCORED TECHNICAL"]
    E --> RULES
    S --> RULES
    C --> RULES
    T --> RULES
    RULES{"Can a code rule answer it?"}
    RULES -->|"yes"| DET["Deterministic check"]
    RULES -->|"no, needs judgment"| SEM["Semantic check (AI)"]
```

### Step B: deterministic checks (code, no AI)

```mermaid
flowchart LR
    subgraph RULES["Rules computed in code"]
        R1["Average revenue of the last 3 years<br/>vs threshold in MAD"]
        R2["Headcount vs minimum"]
        R3["Certification held in the company profile?"]
        R4["References: sector + completion certificate<br/>+ last 5 years, counted"]
        R5["Team: '1 chef de projet (10 ans),<br/>3 ingénieurs (4 ans)' → CVs assigned,<br/>shortfall computed"]
        R6["Attestation: issued before the deadline?<br/>still valid on the deadline?"]
        R7["Scoring grid: '< 60/85 éliminatoire'<br/>→ reported as a risk"]
    end
    RULES --> OUT["Status + reason + exact source<br/>ex: 'moyenne 51,8 M MAD ; seuil 12,7 M MAD'<br/>source: company profile"]
```

### Step C: semantic check (GPT-5.5 + RAG), only when no rule applies

```mermaid
flowchart LR
    R["Requirement text"] --> S["Hybrid search<br/>top 6 company chunks"]
    S --> AI(("GPT-5.5"))
    R --> AI
    D["Tender deadline"] --> AI
    AI --> O["status: satisfied / not satisfied /<br/>unknown / needs review<br/>+ reason + source IDs used"]
    O --> V{"Did it cite only sources<br/>it was actually given?"}
    V -->|"no"| U["Forced back to 'unknown'<br/>(no proof, no satisfied)"]
    V -->|"yes"| K["Kept"]
```

**What GPT-5.5 sees:** one requirement, the 6 retrieved company passages with their IDs, and the deadline. **It never sees** the whole company database, other requirements, or the decision.

### Step D: the decision (code, never the AI)

```mermaid
flowchart TD
    M["All evidence matches"] --> B{"An ELIGIBILITY condition<br/>proven NOT satisfied?"}
    B -->|"yes"| NG["NO-GO<br/>blockers listed first"]
    B -->|"no"| U{"An eligibility condition<br/>still uncertain?"}
    U -->|"yes"| NR["NEEDS REVIEW<br/>(a human decides)"]
    U -->|"no"| GO["GO"]
    GO --> A["+ action list: attestations to renew,<br/>sworn statement to sign, certificate to attach"]
    NG --> A
```

- **Eligibility score:** how well the participation conditions are met.
- **Readiness score:** how much work remains before submitting (documents, signatures).
- **On the 10 supplied tenders:** 6 Go and 4 No-Go, exactly the split announced by the organizers, with the rules they confirmed on Discord (No-Go: AO-002 ISO 22301, AO-007 project manager 12 years for 13, AO-008 and AO-010 ISO 45001). No tender name is hard-coded.

---

## 5. WRITER agent — the technical proposal

### Step A: the plan and the evidence are prepared in code

```mermaid
flowchart TD
    REQ[("Requirements")] --> ROUTE["Each requirement routed<br/>to one of 7 sections (code)"]
    ROUTE --> S1["1. Compréhension du besoin"]
    ROUTE --> S2["2. Méthodologie"]
    ROUTE --> S3["3. Plan d'assurance qualité"]
    ROUTE --> S4["4. Équipe proposée"]
    ROUTE --> S5["5. Références similaires"]
    ROUTE --> S6["6. Planning"]
    ROUTE --> S7["7. Moyens matériels et logiciels"]
    DB[("Company tables")] --> EV["Evidence per section (code)"]
    RAG[("RAG: past proposals only")] --> EV
    EV -->|"profile"| S1
    EV -->|"past proposals"| S2
    EV -->|"profile + past proposals"| S3
    EV -->|"ONLY the CVs assigned by<br/>the staffing plan"| S4
    EV -->|"references of the tender's sector"| S5
    EV -->|"past proposals"| S6
    EV -->|"past proposals"| S7
```

### Step B: what GPT-4.1 sees for one section

```mermaid
flowchart LR
    subgraph IN["Input (one section at a time)"]
        direction TB
        I1["Section title + goal"]
        I2["Tender object"]
        I3["The section's requirements (with pages)"]
        I4["Qualifier findings<br/>ex: 'team: 1 developer missing'"]
        I5["Staffing plan (team section)<br/>roles · assigned CVs · missing count"]
        I6["Allowed evidence<br/>ID + text for each source"]
        I7["Human guidance<br/>approved sections · corrections · instruction"]
    end
    subgraph OUT["Output (strict JSON)"]
        direction TB
        O1["paragraphs, each with its sourceIds"]
        O2["addressedRequirementIds"]
        O3["missingItems"]
    end
    IN --> AI(("GPT-4.1")) --> OUT
```

**Main instructions given to GPT-4.1:**
- every company fact must come from the allowed evidence;
- if something is missing, write `[À COMPLÉTER : …]` instead of inventing;
- never call an attestation "valid";
- never claim the team or the references are complete when the Qualifier found a gap;
- human corrections take priority.

### Step C: the validator (code) and the retry loop

```mermaid
flowchart TD
    D["Draft from GPT-4.1"] --> V{"Validator (code)"}
    V --> C1["Cited sources were provided?"]
    V --> C2["Every number appears in the cited sources?"]
    V --> C3["Every certification proven by a source?"]
    V --> C4["No 'attestation valide' claim?"]
    V --> C5["No internal ID (REF-03) in the text?"]
    V --> C6["Known gaps marked [À COMPLÉTER]?"]
    C1 & C2 & C3 & C4 & C5 & C6 --> OK{"All pass?"}
    OK -->|"no, 1st attempt"| R["Retry once with the list of errors"] --> D
    OK -->|"no, 2nd attempt"| NR["Saved as À REVOIR<br/>with the errors shown in red"]
    OK -->|"yes but [À COMPLÉTER] present"| NR2["Saved as À REVOIR"]
    OK -->|"yes, nothing missing"| G["Saved as GÉNÉRÉ"]
    NR --> P{"Section edited or approved<br/>by a human?"}
    NR2 --> P
    G --> P
    P -->|"yes"| KEEP["NEVER overwritten<br/>(enforced in the database)"]
    P -->|"no"| SAVE[("proposal_sections")]
```

---

## 6. Human review — the person stays in charge

```mermaid
stateDiagram-v2
    [*] --> Généré: Writer, all checks passed
    [*] --> ÀRevoir: Writer, missing items or errors
    Généré --> Validé: human clicks Valider
    ÀRevoir --> Validé: human clicks Valider (refused if red errors)
    Généré --> ÀRevoir: human edits the text
    ÀRevoir --> ÀRevoir: human edits the text (history kept)
    ÀRevoir --> ÀRevoir: Régénérer avec une consigne (old text kept)
    Validé --> ÀRevoir: Rouvrir
```

- **Every human edit** is saved with the previous text, so nothing is lost.
- **A human instruction** (for example "always mention the security lead") is passed to the Writer for the following sections.
- **Only a human** can move a section to *Validé*. The AI never approves anything.

---

## 7. COMPLIANCE agent — the final check before validation

### What it checks

```mermaid
flowchart TD
    P[("Proposal sections")] --> R["Rules in code"]
    Q[("Requirements + Qualifier result")] --> R
    C[("Company data")] --> R
    T[("Tender pages")] --> R
    R --> R1["Eliminatory blocker still open? → BLOCKER"]
    R --> R2["Certification written but not held? → BLOCKER"]
    R --> R3["Amount/year attached to the wrong client? → ERROR"]
    R --> R4["CV years written wrongly? → ERROR"]
    R --> R5["Number found in no source? → ERROR"]
    R --> R6["Team or reference gap hidden? → ERROR"]
    R --> R7["[À COMPLÉTER] left? → ERROR"]
    R --> R8["Piece to provide before submission? → ERROR / WARNING"]
    R --> R9["Mandatory requirement not answered? → ERROR / WARNING"]
    R --> R10["Unreadable or OCR pages? → WARNING / INFO"]
    P --> M(("GPT-5.5<br/>one section at a time"))
    M --> M1["Contradiction with the tender"]
    M --> M2["Claim with no proof"]
    M --> M3["Vague answer that dodges a requirement"]
    M1 & M2 & M3 --> VQ{"The quoted passage exists<br/>word for word in the section?"}
    VQ -->|"no"| DROP["Finding discarded<br/>(the reviewer cannot invent either)"]
    VQ -->|"yes"| KEEP["Finding kept"]
```

**What GPT-5.5 sees for one section:** the section text, the section's requirements, and only the sources that section cited. It is told not to judge numbers and certifications (the code does that) and not to report gaps already honestly marked `[À COMPLÉTER]`.

### The repair loop (LangGraph)

```mermaid
flowchart TD
    S(["Start"]) --> REV["Review:<br/>rules + GPT-5.5"]
    REV --> Q{"Repairable problems<br/>in AGENT sections?<br/>and fewer than 2 rounds done?"}
    Q -->|"yes"| FIX["Writer rewrites each affected section<br/>with the problems as its instruction"]
    FIX --> REV
    Q -->|"no"| SAVE["Findings saved"]
    SAVE --> H["Human sections are never rewritten:<br/>their findings go to the human"]
```

### Human decisions on findings

```mermaid
flowchart LR
    F["Open finding"] --> A["Marquer résolu"]
    F --> B["Accepter le risque<br/>(reason required)"]
    A --> N{"Next review:<br/>can the code see the problem<br/>in the text again?"}
    N -->|"yes (ex: 'ISO 45001' still written)"| RE["Reopened: the problem is still there"]
    N -->|"no (ex: attestation renewed)"| KP["Stays resolved"]
    B --> KA["Always kept"]
```

### The validation gate

```mermaid
flowchart TD
    V["Valider le mémoire final"] --> G1{"All 7 sections validated?"}
    G1 -->|"no"| REF["REFUSED<br/>with the list of reasons"]
    G1 -->|"yes"| G2{"Compliance ran after<br/>the last change?"}
    G2 -->|"no"| REF
    G2 -->|"yes"| G3{"Any open ERROR or BLOCKER?"}
    G3 -->|"yes"| REF
    G3 -->|"no"| OK["VALIDATED<br/>→ final DOCX"]
```

---

## 8. Export — what leaves the application

```mermaid
flowchart LR
    S[("Sections")] --> M["Export model (code)"]
    M --> D{"Proposal validated<br/>by the gate?"}
    D -->|"no"| DR["Word file with a notice:<br/>'Document de travail : N sections non validées,<br/>N points à compléter, N points bloquants'"]
    D -->|"yes"| FI["Clean final Word file"]
    DR --> C["Content: title, company, tender,<br/>7 numbered sections,<br/>[À COMPLÉTER] highlighted in yellow,<br/>appendix of cited evidence"]
    FI --> C
    C --> N["Never exported: database IDs,<br/>scores, model names, validator details"]
```

---

## 8b. ORCHESTRATOR agent — one click runs everything

```mermaid
flowchart TD
    B(["👤 Analyser l'appel d'offres"]) --> P["Plan: OCR → Extractor → Qualifier → Décision → Writer → Compliance"]
    P --> R{"Result already up to date?"}
    R -->|"yes"| SK["Step reused (no AI cost)"]
    R -->|"no"| RUN["Agent runs"]
    RUN -->|"error"| RT["Automatic retry"]
    RT -->|"error again"| ESC["Stops with a clear message:<br/>👤 Reprendre à l'étape en échec"]
    RUN --> CP[("State checkpointed in Postgres<br/>after every step")]
    SK --> CP
    CP --> D{"Decision not Go?"}
    D -->|"yes"| ASK["⏸ Pauses and asks the human:<br/>continue or stop"]
    D -->|"no"| NEXT["Next step"]
    ASK --> NEXT
    CRASH["💥 Crash / restart"] --> RES["Resumes from the last checkpoint"]
```

- **Plans:** one LangGraph graph holds the whole analysis and decides the next step.
- **Relaunches failing agents:** a retry policy on every step, plus resume from the Postgres checkpoint after a crash.
- **Escalates to the human:** a LangGraph `interrupt` at the Go / No-Go decision, and a clear stop when an agent keeps failing.

---

## 8c. Bonus analyses — contradictions in the CPS and similar past contracts

Both run inside the existing steps and never fail the analysis: if one breaks, the
decision and the mémoire are produced anyway, and the error is logged.

### Contradictions inside the tender file (after the Extractor)

`packages/agents/src/cps-consistency.js`, same principle as everywhere: **the AI proposes, the code decides.**

| Layer | What it compares | Who decides |
|---|---|---|
| Code checks | execution delay (cover vs CPS), planning end (M+n) vs delay, provisional deposit (cover vs CPS), estimate vs price schedule total, HT + 20 % VAT = TTC, grading grid total vs « notées sur N points », technical total vs threshold base, project manager years (team table vs clause), deadline vs public session date | Code only, confidence 1, verbatim quotes with pages |
| GPT-5.5 pass (`consistency-v1`) | all extracted requirements, looking for any other incompatible pair (subcontracting forbidden vs allowed, payment 60 vs 90 days…) | The code keeps a proposal only if both requirement ids exist, they share a subject word, and their quotes state **different values** or **opposite permissions**. Kept findings are capped at 80 % confidence and shown « à confirmer » |

Each contradiction carries its two pages (one click opens the PDF on the quote) and a
drafted **question for the buyer** (« demande d'éclaircissement »), also written in the
DOCX summary.

Measured: 0 contradictions on the 10 organizer tenders, the 80-page CPS and TEST-1/2/3
(consistent files; the model proposed 0 as well). On TEST-4, which has 5 planted
contradictions: 5/5 found, 3 by code and 2 by the model after code validation. OCR noise
(« à10h00 », curly apostrophes) and per-lot delays are covered by tests.

### Similar past contracts (with the Qualifier)

`packages/agents/src/market-comparison.js`. There is no public award database in the
subject, so « les derniers marchés attribués similaires » are the contracts already awarded
to the company (its references). The code reads the tender's buyer, sector, estimate (HT)
and delay from the pages, ranks the references by same sector (0.4), same buyer (0.2),
object similarity from pgvector embeddings (0.4) and recency, then compares:

- size: inside the range of similar contracts, or « N fois plus gros » (capacity risk);
- delay: shorter than every similar contract (tight planning) or longer (team availability);
- buyer: « vous avez déjà travaillé pour … » with the closest contract;
- the two closest past proposals (mémoires déjà rendus).

No model writes any of these sentences: every figure comes from the tender pages or the
reference table.

## 9. Where things run

```mermaid
flowchart LR
    B["Browser"] --> W["web<br/>nginx + React"]
    W -->|"/api"| A["api<br/>Fastify"]
    A --> PG[("postgres<br/>+ pgvector")]
    A --> RD[("redis<br/>job queues")]
    RD --> WK["worker<br/>runs all agents"]
    WK --> PG
    WK --> OCR["ocr<br/>PaddleOCR"]
    WK --> LLM["Azure GPT-4.1<br/>Numeos GPT-5.5 + embeddings"]
    ST["setup<br/>(one-shot: seed + index)"] --> PG
```

- `docker compose up --build` starts all seven services.
- The API never runs an AI call itself. It puts a job in a queue, and the worker runs it, so the interface never freezes.
- The same job cannot be queued twice. A job interrupted by a restart is shown as interrupted, never as running forever.

---

## 10. Summary table: what each AI sees, does, and who checks it

| Agent | Model | Sees | Does | Never does | Checked by |
| --- | --- | --- | --- | --- | --- |
| Extractor | GPT-4.1 | 3 pages of tender text at a time | Lists requirements with page + exact quotation | Judge the company | Code: the quotation must exist on the page, one retry |
| Qualifier | GPT-5.5 (+ embeddings) | One requirement + 6 retrieved company passages + deadline | Judges requirements no rule can check | Decide Go / No-Go | Code: only cited, provided sources count; the decision is computed in code |
| Writer | GPT-4.1 | One section: requirements, Qualifier findings, staffing plan, allowed evidence, human guidance | Writes paragraphs linked to sources, marks gaps | Invent facts, overwrite a human section | Code validator (6 checks), one retry; then a human |
| Compliance | GPT-5.5 | One section: its text, its requirements, its cited sources | Finds contradictions, unproven claims, vague answers | Approve the proposal | Code: the quote must exist verbatim; the gate is in code; the final decision is human |
| Orchestrator | LangGraph (no LLM of its own) | The analysis state: which steps are done, the decision, the human answer | Plans the steps, retries failures, pauses for a human, resumes after a crash | Judge requirements or write content | Its state is checkpointed in Postgres; every pause waits for a human answer |

## 11. Five points to say to the jury

1. **Five agents with separate jobs**, connected by data contracts (Zod schemas). The Extractor never judges, the Qualifier never writes, the Writer never approves, Compliance never validates alone, and the Orchestrator only plans, retries, and escalates.
2. **Traceability everywhere:** every requirement points to a page and an exact quotation; every company claim points to a reference, a CV, or the profile.
3. **The AI proposes, the code verifies:** numbers, dates, certifications, counts, and the Go / No-Go decision are computed or checked in code.
4. **Honest about gaps:** missing evidence becomes `[À COMPLÉTER]`, a blocker, or "needs review", never an invented answer.
5. **The human stays in control:** edits are protected and reused, risks are accepted only with a reason, and validation is refused while a blocking problem remains.
