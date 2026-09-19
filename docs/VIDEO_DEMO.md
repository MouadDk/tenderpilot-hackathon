# Video demo — 2 to 3 minutes

The cahier asks for **a 2-minute video: the problem in fifteen seconds, then the
demonstration. Show the agent reasoning, not only the result.** Pitch and video are 10 % of
the grade, and the video is usually the jury's first contact with the product.

This script runs **2:30**. A 2:00 cut is marked at the end. Spoken lines are in French,
like the interface; narrate in English if you prefer, the timings hold.

Every figure quoted below was measured in the running application — do not invent new ones
on camera, and if a number differs on the day, read what is on screen.

---

## Before you record

1. `docker compose up -d` and wait for the sidebar footer to read **« Tous les services répondent »**.
2. Check the baseline: **Profil entreprise** must show exactly **ISO 9001:2015, ISO 27001:2022, Qualiopi**. If `ISO 22301:2019` is still there, remove it — the whole demo depends on it being absent.
3. Type `AO-2026` in the sidebar filter. The list drops from 28 to the 10 real tenders and stays clean on camera.
4. Pre-run **TEST-4-CONTRADICTIONS** once so its contradictions and its mémoire are ready to show.
5. Leave **AO-2026-002** analysed and No-Go, and keep one tender **un-analysed** (upload it live — agents working is the most convincing moment).
6. 1080p, browser zoom 110 %, notifications off, user view (`?mode=user`). Rehearse once with a timer.

---

## The script

### 0:00 – 0:15 · The problem

**Screen:** the home page, nothing uploaded.

> Une PME marocaine qui répond à un appel d'offres public doit lire un CPS de soixante à cent pages, vérifier son éligibilité, réunir ses pièces et rédiger un mémoire technique. Trois à cinq jours de travail. Et beaucoup sont écartées pour une seule pièce manquante, ou une clause éliminatoire jamais vue.

### 0:15 – 0:50 · The agents work, the decision lands

**Screen:** drop `AO-2026-002.pdf` on the page. The agent cards light up one after the other.

> TenderPilot confie ce travail à cinq agents, orchestrés par un graphe LangGraph. Je dépose l'avis. L'Extractor lit chaque page et sort les exigences avec leur citation exacte. Le Qualifier les confronte au profil de l'entreprise : références, CV, certifications, attestations.

**Screen:** the red **NO-GO** banner appears. Point at the chips.

> Moins d'une minute : No-Go. Un point bloquant — la certification ISO 22301, que l'entreprise ne détient pas. Éligibilité 75 sur 100, et cinq actions à mener avant le dépôt.

**Screen:** click **« Page 2 de l'avis »** on the blocker. The source panel opens, the passage highlighted in yellow.

> Un clic, et je lis la clause moi-même, surlignée dans la page. Rien n'est affirmé sans sa source.

### 0:50 – 1:15 · The strongest part: the AI proposes, the code decides

**Screen:** on the **Extractor** card, click **« Journal d'exécution 🔍 »**.

> Et voici ce que les agents ont réellement fait. Ce journal n'est pas une mise en scène : modèle GPT-4.1, version du prompt, durée réelle. Le modèle a proposé cinquante-deux exigences. Le code en a retenu quarante-sept, et **en a rejeté cinq** : leur citation était introuvable dans la page citée. Une exigence que le code ne peut pas vérifier n'est jamais enregistrée.

*This is the moment that separates the project from a chat wrapper. Do not rush it.*

**Screen:** close, then open the **Qualifier** journal for one second.

> Même principe ici : douze exigences tranchées par une règle en code, les autres jugées sur preuves retrouvées par recherche sémantique. La décision Go / No-Go, elle, est toujours calculée par le code.

### 1:15 – 1:45 · The human decides, and the profile is alive

**Screen:** the amber card « La décision est NO-GO. Voulez-vous quand même rédiger un mémoire technique ? »

> Sur un No-Go, l'Orchestrator s'interrompt et me demande avant d'écrire quoi que ce soit. C'est un interrupt LangGraph, l'état est sauvegardé en base.

**Screen:** **Profil entreprise** → certifications → type `ISO 22301:2019` → **＋ Ajouter**. Back to AO-2026-002 → **« Relancer l'analyse »**. Cut the wait in editing.

> Je corrige le profil de l'entreprise : nous venons d'obtenir l'ISO 22301. Je relance l'analyse. La décision bascule en Go, sans point bloquant. Les agents raisonnent sur les données réelles de l'entreprise, pas sur un modèle de réponse.

### 1:45 – 2:10 · The mémoire, and the refusal to validate

**Screen:** **Mémoire technique** tab. Click a source chip under a paragraph, show a yellow « à compléter » marker, edit a section and save it.

> Le Writer rédige le mémoire section par section. Chaque paragraphe porte la référence ou le CV dont il vient. Quand l'entreprise n'a pas la preuve, il écrit « à compléter » au lieu d'inventer. Je réécris une section : ma version est protégée et guide les suivantes.

**Screen:** the Compliance findings, then the refused **Valider** button with its reasons.

> Compliance relit tout contre la checklist, fait corriger le Writer en deux tours au maximum, et refuse la validation tant qu'une pièce bloquante manque. L'export Word porte la mention « document de travail » jusqu'à la validation.

### 2:10 – 2:30 · The bonus, and the close

**Screen:** open `TEST-4-CONTRADICTIONS`, Décision tab, « Contradictions dans le dossier ».

> En bonus, TenderPilot repère les contradictions du dossier lui-même : ici deux délais et deux cautionnements incompatibles, chacun avec ses deux pages et une demande d'éclaircissement prête à envoyer au maître d'ouvrage.

> Six Go, quatre No-Go sur les dix avis fournis — exactement la répartition annoncée. Une commande pour tout lancer. Et chaque phrase vérifiable en un clic. C'est TenderPilot.

---

## The 2:00 cut

Drop **1:45 – 2:10** (the mémoire and the validation gate) and close right after the profile
flip with the last two sentences. You keep the two things that win points: the rejected
citations, and the decision changing because the company data changed.

---

## What to highlight, and why it scores

| # | Highlight | Grading criterion | Where it shows |
| --- | --- | --- | --- |
| 1 | **Five agents on a LangGraph graph**, Postgres checkpoints, retries, human interrupt | Agentic depth, 30 % | The agent row, the Orchestrator card, the amber decision request |
| 2 | **52 proposed → 47 kept → 5 rejected for an unverifiable citation** | Guardrails, 20 % | Extractor execution journal |
| 3 | **The decision is computed in code**, never by the model | Guardrails, 20 % | Qualifier journal: 12 code checks vs model judgements on evidence |
| 4 | **Every claim traceable in one click**, on scans and on text pages alike | The cahier's tie-breaker | Source panel, yellow highlight |
| 5 | **The profile is alive**: add a certification, the verdict flips | Live on unprepared cases, 25 % | AO-2026-002 No-Go → Go |
| 6 | **Compliance refuses to validate** while a piece is missing | The cahier, literally | The refused Valider button |
| 7 | **Unreadable pages declared, never guessed** | Jury test scenario | Banner listing the unread pages |
| 8 | **Contradictions inside the tender**, each with a question for the buyer | Bonus | TEST-4 |
| 9 | **6 Go / 4 No-Go**, the organizers' split | Real result | The tender list |
| 10 | **One command, 174 automated tests** | Technical quality, 15 % | `docker compose up --build`, `pnpm test` |

---

## Figures you can quote (all measured)

| Where | Figure |
| --- | --- |
| Dataset | 6 Go / 4 No-Go — No-Go: AO-2026-002, 007, 008, 010 |
| AO-2026-002 | No-Go, 1 blocker (ISO 22301), eligibility 75/100, readiness 46/100, 5 actions, 52 requirements |
| AO-2026-003 | Extractor: 52 proposed, 47 kept, **5 rejected**; Qualifier: 12 code checks, 10 model judgements; Writer 7/7 sections |
| AO-2026-007 | No-Go — project manager 13 years required, best CV 12 |
| TEST-4 | 37 requirements, 4 internal contradictions, Compliance repaired 4 sections in 2 rounds |
| 80-page CPS | 290 requirements, 3 unreadable pages declared |
| Scans | AO-2026-004 and AO-2026-009 read by OCR, quote boxed on the scan |
| Tests | 174 |

---

## Do not show

- The developer mode, unless you have time left — the user view already proves the agents reason.
- The tender list unfiltered: 18 test files (`corrupt.pdf`, `big.pdf`, `ai-down.pdf`…) look like clutter.
- Any long wait. Cut the analysis time in editing; the jury tests the live speed themselves.

## After recording

1. Remove `ISO 22301:2019` from the profile so the dataset split is 6 / 4 again.
2. Put the video link at the top of the README, commit, push.
