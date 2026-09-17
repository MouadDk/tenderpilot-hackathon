# TenderPilot workflow diagrams

These diagrams show the responsibility of each process, the data contract passed to the next process, and how the complete system works together.

## 1. Tender upload

```mermaid
flowchart LR
    USER["User"] -->|"Select PDF"| WEB["React web application"]
    WEB -->|"POST /tenders"| API["Fastify API"]
    API --> VALIDATE{"Valid PDF?"}
    VALIDATE -->|"No"| ERROR["Return validation error"]
    VALIDATE -->|"Yes"| HASH["Calculate SHA-256"]
    HASH --> DUP{"Hash already exists?"}
    DUP -->|"Yes"| EXISTING["Return existing tender"]
    DUP -->|"No"| FILES["Save in data/uploads"]
    FILES --> CONTRACT["Validate Tender contract"]
    CONTRACT --> POSTGRES[("PostgreSQL: tenders")]
    POSTGRES --> QUEUE["Add extraction job"]
    QUEUE --> REDIS[("Redis queue")]
    POSTGRES -->|"Tender ID and uploaded status"| WEB
```

The result of this process is a valid `Tender` record and a queued extraction job.

## 2. PDF extraction and OCR

```mermaid
flowchart TD
    REDIS[("Redis queue")] --> WORKER["Document worker"]
    WORKER --> LOAD["Load original PDF"]
    LOAD --> SPLIT["Process each page"]
    SPLIT --> TEXT["Extract embedded text"]
    TEXT --> ENOUGH{"Enough readable text?"}
    ENOUGH -->|"Yes"| TEXT_RESULT["Method: text"]
    ENOUGH -->|"No"| IMAGE["Render page image"]
    IMAGE --> OCR["Run OCR"]
    OCR --> READABLE{"OCR readable?"}
    READABLE -->|"Yes"| OCR_RESULT["Method: ocr"]
    READABLE -->|"No"| UNREADABLE["Method: unreadable"]
    TEXT_RESULT --> PAGE_CONTRACT["Validate TenderPage"]
    OCR_RESULT --> PAGE_CONTRACT
    UNREADABLE --> PAGE_CONTRACT
    PAGE_CONTRACT --> PAGES[("PostgreSQL: tender_pages")]
    PAGES --> MORE{"More pages?"}
    MORE -->|"Yes"| SPLIT
    MORE -->|"No"| RUN["Complete ExtractionRun"]
    RUN --> READY["Tender status: ready or needs_review"]
```

The result is page-bounded text. Every page keeps its original page number, extraction method, confidence, and warnings.

## 3. Company data import

```mermaid
flowchart LR
    JSON["Company profile JSON"] --> IMPORTER["Company importer"]
    CSV1["References CSV"] --> IMPORTER
    CSV2["Team CSV"] --> IMPORTER
    DOCS["Certificates and company PDFs"] --> IMPORTER
    PAST["Past proposals"] --> IMPORTER
    IMPORTER --> NORMALIZE["Normalize fields"]
    NORMALIZE --> CONTRACTS{"Validate company contracts"}
    CONTRACTS -->|"Invalid"| REVIEW["Import report and human correction"]
    CONTRACTS -->|"Valid"| STRUCTURED[("PostgreSQL structured company data")]
    CONTRACTS -->|"Text content"| CHUNKS["Create evidence chunks"]
    CHUNKS --> EMBED["Create embeddings"]
    EMBED --> VECTOR[("pgvector evidence index")]
```

This process creates `CompanyProfile`, `CompanyDocument`, `ReferenceProject`, and `TeamMember` records. Embeddings are a retrieval tool, not an additional agent.

## 4. Extractor agent

```mermaid
flowchart TD
    PAGES[("TenderPage records")] --> INPUT["Select page-bounded text"]
    INPUT --> PROMPT["Extractor prompt"]
    PROMPT --> MODEL["GPT-4.1"]
    MODEL --> OUTPUT["Candidate requirements"]
    OUTPUT --> ZOD{"Requirement schema valid?"}
    ZOD -->|"No"| RETRY["Repair or retry structured output"]
    RETRY --> MODEL
    ZOD -->|"Yes"| CITATION{"Page and excerpt valid?"}
    CITATION -->|"No"| FLAG["Mark needs_review"]
    CITATION -->|"Yes"| REQUIREMENTS[("PostgreSQL: requirements")]
    FLAG --> REQUIREMENTS
```

The Extractor produces `Requirement` objects. Each one contains a category, severity, source page, exact excerpt, and confidence.

## 5. Qualifier agent

```mermaid
flowchart TD
    REQ[("Requirements")] --> CLASSIFY{"Requirement type?"}
    COMPANY[("Structured company data")] --> CLASSIFY
    CLASSIFY -->|"Number, date, amount, count"| RULES["Deterministic checks"]
    CLASSIFY -->|"Semantic similarity"| SEARCH["Embedding search in pgvector"]
    VECTOR[("Company evidence vectors")] --> SEARCH
    SEARCH --> EVIDENCE["Retrieved company evidence"]
    RULES --> MATCH["Build EvidenceMatch"]
    EVIDENCE --> REASON["GPT-5.5 evidence reasoning"]
    REASON --> MATCH
    MATCH --> MATCH_VALID{"EvidenceMatch valid?"}
    MATCH_VALID -->|"No"| REVIEW["needs_review"]
    MATCH_VALID -->|"Yes"| ALL{"All requirements checked?"}
    REVIEW --> ALL
    ALL -->|"No"| CLASSIFY
    ALL -->|"Yes"| DECISION{"Eliminatory blocker?"}
    DECISION -->|"Yes"| NOGO["Decision: no_go"]
    DECISION -->|"Uncertain evidence"| NEEDS["Decision: needs_review"]
    DECISION -->|"No blocker"| GO["Decision: go"]
    NOGO --> QUAL[("Qualification")]
    NEEDS --> QUAL
    GO --> QUAL
```

The Qualifier must cite company sources. A `satisfied` result without evidence is rejected, and a `no_go` result must identify a blocker.

## 6. Writer agent and human revision

```mermaid
flowchart TD
    QUAL[("Approved Qualification")] --> PLAN["Build proposal section plan"]
    REQS[("Relevant Requirements")] --> PLAN
    EVIDENCE[("Approved company evidence")] --> PLAN
    PLAN --> SECTION["Select one section"]
    REVISIONS[("Previous HumanRevision records")] --> PROMPT["Writer prompt"]
    SECTION --> PROMPT
    PROMPT --> MODEL["GPT-4.1"]
    MODEL --> DRAFT["ProposalSection draft"]
    DRAFT --> VALID{"Schema and evidence valid?"}
    VALID -->|"No"| RETRY["Regenerate or mark needs_review"]
    RETRY --> PROMPT
    VALID -->|"Yes"| HUMAN{"Human review"}
    HUMAN -->|"Approve"| APPROVED["Section approved"]
    HUMAN -->|"Edit"| REVISION["Save HumanRevision"]
    HUMAN -->|"Feedback"| FEEDBACK["Regenerate with instruction"]
    REVISION --> APPROVED
    FEEDBACK --> PROMPT
    APPROVED --> MORE{"More sections?"}
    MORE -->|"Yes"| SECTION
    MORE -->|"No"| PROPOSAL[("Complete Proposal")]
```

The Writer uses only approved evidence and must preserve human changes. A generated section never silently replaces a human-edited section.

## 7. Compliance agent

```mermaid
flowchart TD
    TENDER[("Tender and Requirements")] --> CHECK["Compliance review"]
    PROPOSAL[("Proposal sections")] --> CHECK
    EVIDENCE[("Evidence matches")] --> CHECK
    CHECK --> RULES["Deterministic completeness checks"]
    CHECK --> MODEL["GPT-5.5 semantic review"]
    RULES --> FINDINGS["ComplianceFinding records"]
    MODEL --> FINDINGS
    FINDINGS --> RESULT{"Finding severity?"}
    RESULT -->|"No open errors"| PASS["Proposal compliant"]
    RESULT -->|"Repairable"| WRITER["Return section to Writer"]
    RESULT -->|"Missing evidence or blocker"| HUMAN["Require human review"]
    WRITER --> PROPOSAL
    HUMAN --> DECISION{"Human decision"}
    DECISION -->|"Provide evidence or edit"| CHECK
    DECISION -->|"Accept risk"| ACCEPT["Record accepted risk"]
    DECISION -->|"Stop"| BLOCKED["Block export"]
    ACCEPT --> CHECK
```

The Compliance agent checks mandatory coverage, factual support, administrative documents, staffing, reference counts, unreadable pages, and proposal structure.

## 8. Orchestrator agent

```mermaid
stateDiagram-v2
    [*] --> Uploaded
    Uploaded --> Extracting
    Extracting --> NeedsHumanReview: unreadable pages
    Extracting --> ExtractingRequirements: pages ready
    ExtractingRequirements --> NeedsHumanReview: invalid citations
    ExtractingRequirements --> Qualifying: requirements valid
    Qualifying --> Rejected: no_go
    Qualifying --> NeedsHumanReview: uncertain evidence
    Qualifying --> Drafting: go
    NeedsHumanReview --> Qualifying: evidence corrected
    NeedsHumanReview --> ExtractingRequirements: citation corrected
    Drafting --> HumanSectionReview
    HumanSectionReview --> Drafting: edit or regenerate
    HumanSectionReview --> ComplianceReview: sections approved
    ComplianceReview --> Drafting: repairable findings
    ComplianceReview --> NeedsHumanReview: unsupported claim or blocker
    ComplianceReview --> ExportReady: compliant
    ExportReady --> Exported
    Rejected --> [*]
    Exported --> [*]
```

The Orchestrator is the LangGraph.js workflow. It moves shared state between specialist agents, applies retry limits, pauses for humans, and records every transition.

## 9. Complete end-to-end TenderPilot workflow

```mermaid
flowchart TD
    USER["User uploads tender PDF"] --> WEB["React web application"]
    WEB --> API["Fastify API"]
    API --> FILES[("Original PDF storage")]
    API --> TENDER[("PostgreSQL Tender")]
    API --> QUEUE[("Redis job queue")]

    QUEUE --> PROCESSOR["PDF and OCR processor"]
    FILES --> PROCESSOR
    PROCESSOR --> PAGES[("TenderPage records")]
    PROCESSOR --> PAGE_REVIEW{"Unreadable page?"}
    PAGE_REVIEW -->|"Yes"| HUMAN1["Human document review"]
    HUMAN1 --> PROCESSOR
    PAGE_REVIEW -->|"No"| EXTRACTOR["Extractor agent - GPT-4.1"]
    PAGES --> EXTRACTOR

    EXTRACTOR --> REQUIREMENTS[("Requirements with page citations")]
    REQUIREMENTS --> QUALIFIER["Qualifier agent - GPT-5.5"]
    COMPANY[("Structured company data")] --> QUALIFIER
    VECTORS[("pgvector company evidence")] --> QUALIFIER
    QUALIFIER --> QUALIFICATION[("Qualification and EvidenceMatch")]

    QUALIFICATION --> DECISION{"Decision"}
    DECISION -->|"no_go"| NOGO["Explain blockers and stop"]
    DECISION -->|"needs_review"| HUMAN2["Human evidence review"]
    HUMAN2 --> QUALIFIER
    DECISION -->|"go"| WRITER["Writer agent - GPT-4.1"]

    REQUIREMENTS --> WRITER
    COMPANY --> WRITER
    QUALIFICATION --> WRITER
    WRITER --> SECTIONS[("Proposal sections")]
    SECTIONS --> HUMAN3["Human edit and approval"]
    HUMAN3 -->|"Edit or feedback"| WRITER
    HUMAN3 -->|"Approved"| COMPLIANCE["Compliance agent - GPT-5.5"]

    REQUIREMENTS --> COMPLIANCE
    QUALIFICATION --> COMPLIANCE
    COMPLIANCE --> FINDINGS[("Compliance findings")]
    FINDINGS --> COMPLIANT{"Compliant?"}
    COMPLIANT -->|"Repairable"| WRITER
    COMPLIANT -->|"Human decision needed"| HUMAN4["Human compliance review"]
    HUMAN4 --> COMPLIANCE
    COMPLIANT -->|"Yes"| EXPORT["Generate DOCX and PDF"]
    EXPORT --> DOWNLOAD["User downloads approved proposal"]

    ORCHESTRATOR["LangGraph Orchestrator"] -.-> PROCESSOR
    ORCHESTRATOR -.-> EXTRACTOR
    ORCHESTRATOR -.-> QUALIFIER
    ORCHESTRATOR -.-> WRITER
    ORCHESTRATOR -.-> COMPLIANCE
```

The solid arrows show the business data flow. The dotted arrows show that the Orchestrator controls when each processing step or agent runs.

## 10. Data passed between processes

| Producer | Output contract | Consumer |
| --- | --- | --- |
| Upload API | `Tender` | PDF processor and Orchestrator |
| PDF/OCR processor | `TenderPage`, `ExtractionRun` | Extractor |
| Company importer | `CompanyProfile`, `CompanyDocument`, `ReferenceProject`, `TeamMember` | RAG, Qualifier, and Writer |
| Extractor | `Requirement[]` | Qualifier, Writer, and Compliance |
| Qualifier | `EvidenceMatch[]`, `Qualification` | Writer, Compliance, and Orchestrator |
| Writer | `Proposal`, `ProposalSection[]` | Human reviewer and Compliance |
| Human reviewer | `HumanRevision[]` | Writer and Compliance |
| Compliance | `ComplianceFinding[]` | Writer, human reviewer, and Orchestrator |
