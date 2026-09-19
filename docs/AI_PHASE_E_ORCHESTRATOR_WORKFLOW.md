# AI Phase E — Orchestrator Workflow

## What Phase E achieves

The Orchestrator is the fifth agent required by the brief: « Planifie, relance les agents en échec, escalade à l'humain ». One click on **Analyser l'appel d'offres** runs the whole analysis. The Orchestrator:

- **plans** the order of the agents and reuses every result that is still up to date;
- **relaunches** a failing agent automatically, and resumes from the last completed step after a crash;
- **escalates** to a human when the decision is not Go, and when an agent keeps failing.

It is a LangGraph graph with a **Postgres checkpointer**: the state of the analysis is saved after every step, so a restart never loses work.

## The plan

```mermaid
flowchart TD
    S(["👤 Analyser l'appel d'offres"]) --> I["1. Lecture du PDF (OCR)<br/>waits for the upload job, or reads the PDF again if it failed"]
    I --> E["2. Extractor<br/>reused if requirements already exist"]
    E --> Q["3. Qualifier<br/>reused if newer than the requirements"]
    Q --> D{"4. Décision Go / No-Go"}
    D -->|"GO"| W["5. Writer<br/>reused if the proposal is complete;<br/>completes only missing sections after a crash"]
    D -->|"NO-GO or uncertain"| H["⏸ LangGraph interrupt:<br/>'Voulez-vous quand même rédiger ?'<br/>with the blockers and their pages"]
    H -->|"👤 Continuer quand même"| W
    H -->|"👤 Arrêter"| STOP(["Analysis stopped"])
    W --> C["6. Compliance<br/>always runs on the current proposal"]
    C --> DONE(["Proposal ready for human review"])
```

**Tout recalculer** redoes every step instead of reusing results. Sections edited or approved by a human stay protected.

## Relaunch, resume, escalate

```mermaid
flowchart TD
    N["An agent step"] --> A1["Attempt 1"]
    A1 -->|"error"| A2["Automatic retry<br/>(LangGraph retry policy, with a delay)"]
    A1 -->|"ok"| CP[("Checkpoint saved in Postgres")]
    A2 -->|"ok"| CP
    A2 -->|"error again"| F["Run stops: FAILED<br/>clear message + failed step shown"]
    F -->|"👤 Reprendre à l'étape en échec"| R["Resume from the checkpoint:<br/>only the failed step runs again"]
    CRASH["💥 Worker crash or restart"] --> STALL["Queue detects the stalled job<br/>and hands it back to the worker"]
    STALL --> R2["Resume from the last checkpoint:<br/>finished steps are not redone"]
```

A run shown as running without any live job (for example while the worker is down) is reported as **interrupted**, with a **Reprendre** button, never as running forever.

## Failure cases (EX-07)

Every failure is classified: **permanent** (retrying would fail the same way, so it is not retried) or **temporary** (retried automatically, then resumable from the checkpoint). The message is always in French and says what to do.

| Case | Kind | What the user sees |
| --- | --- | --- |
| Renamed file (.txt → .pdf) | refused at upload | « Ce fichier n'est pas un vrai PDF… » |
| Empty file | refused at upload | « Le fichier PDF est vide. » |
| File over 50 MB | refused before sending (interface), then by nginx and the API | « Le fichier dépasse la taille maximale de 50 Mo… » (a cut-off file is never saved) |
| Damaged or truncated PDF | permanent | « Le fichier est endommagé ou n'est pas un PDF valide… » |
| Password-protected PDF | permanent | « Le PDF est protégé par un mot de passe… » |
| Every page unreadable (blank or bad scan) | permanent | « Les N pages sont illisibles : impossible d'extraire des exigences sans inventer… » |
| Readable text but no verifiable requirement | permanent | « Aucune exigence n'a pu être extraite avec une citation vérifiable… » |
| Some pages unreadable | not a failure | The rest is analysed; the pages are listed as unreadable, and Compliance reports them |
| AI service unreachable, rate limit, server error | temporary | « Le service d'IA est injoignable… Les étapes terminées sont conservées » + Reprendre |
| Refused key, missing .env variable | permanent | The variable to fix is named |
| Worker stopped or crashed | paused | « Le worker est arrêté » ; the analysis resumes by itself when it restarts |
| Long scanned PDF | — | The reading time limit grows with the page count (45 s per page, 10 min minimum) |

The internal graphs of the Extractor, Writer and Compliance agents are compiled with `checkpointer: false`: they run inside an Orchestrator step, and inheriting its checkpointer made a resumed run replay the previous batch instead of reading the next pages.

## What is saved where

| Store | Content |
| --- | --- |
| LangGraph checkpoint tables (`checkpoints`, `checkpoint_writes`, …) | The graph state after every step, used to resume |
| `pipeline_runs` | What the interface shows: status, steps with attempts and messages, the pending question |
| Each agent's own tables | The results (requirements, qualification, proposal, findings) and their audit runs |

The individual buttons (Extract, Go / No-Go, Mémoire, Conformité) and the Orchestrator call the same agent functions, so both paths behave identically.

## API

| Endpoint | Purpose |
| --- | --- |
| `POST /tenders/:id/pipeline` | Start an analysis (`{ "fresh": true }` recomputes everything); an active run is returned instead of starting a second one |
| `GET /tenders/:id/pipeline` | Latest run with its steps, pending question, and interrupted state |
| `POST /pipeline-runs/:id/answer` | Answer the Go / No-Go question: `{ "action": "continue" \| "stop" }` |
| `POST /pipeline-runs/:id/retry` | Resume a failed or interrupted analysis from its checkpoint |

## Verified

| Scenario | Result |
| --- | --- |
| Brand-new PDF uploaded, then one click | OCR → 57 requirements → GO → 7 sections → Compliance, completed without any other action |
| No-Go tender (AO-2026-002) | Paused with the question and the ISO 22301 blocker; after "Continuer", Writer and Compliance ran |
| No-Go tender, "Arrêter" (AO-2026-008) | Stopped after the decision; the Writer never ran |
| Worker killed during the Writer (AO-2026-010) | After restart, resumed at the Writer without redoing earlier steps; the 3 missing sections were completed |
| Worker restarted during OCR (development reload) | The stalled jobs were handed back and the analysis finished on its own |
