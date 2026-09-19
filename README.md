# TenderPilot

**Une équipe d'agents qui lit un appel d'offres public marocain, dit en moins d'une minute si l'entreprise peut y répondre, et prépare un mémoire technique dont chaque phrase est traçable.**

Hackathon Numeos Technology × ESISA 2026 — Sujet 01.

---

## Le problème

Une PME marocaine qui veut répondre à un appel d'offres doit lire un CPS de 60 à 100 pages, en extraire les exigences, vérifier qu'elle est éligible, rassembler un dossier administratif, puis rédiger un mémoire technique : **trois à cinq jours-homme par dossier**. La plupart ne répondent pas, ou sont écartées sur un vice de forme : une attestation manquante, une exigence éliminatoire non vue.

TenderPilot livre un dossier à 80 % dont l'humain ne fait plus que l'arbitrage :

1. une **matrice de conformité** : chaque exigence typée (éliminatoire, obligatoire, optionnelle), avec sa page source ouverte en un clic ;
2. une **décision Go / No-Go argumentée**, les points bloquants en premier ;
3. un **brouillon de mémoire technique** qui cite les références réelles de l'entreprise, exportable en DOCX ;
4. une **interface de revue** où l'humain valide ou corrige chaque section, et où la correction est conservée.

---

## Démarrage

Prérequis : Git et Docker Desktop (Docker Compose v2.24 ou plus récent).

```bash
git clone <ce dépôt> tenderpilot && cd tenderpilot
cp .env.example .env        # PowerShell : Copy-Item .env.example .env
docker compose up --build
```

Ouvrir **http://localhost:5173**.

- **Clés d'IA :** renseigner dans `.env` les deux blocs fournis par Numeos (`LLM_URL`, `LLM_API_KEY` pour GPT-5.5 et les embeddings ; `AZURE_OPENAI_*` pour GPT-4.1). Sans `.env`, tout démarre quand même : un bandeau rouge nomme les variables vides, et une analyse lancée explique laquelle manque. **Aucune clé n'est versionnée** ; `.env` est ignoré par Git.
- **Données de l'entreprise :** rien à copier. La partie entreprise du jeu de données (fictive : profil, 24 références, 14 CV, 4 attestations, 2 mémoires déjà rendus) est versionnée dans `data/organizer/dataset/` et importée automatiquement par le service `setup`, puis indexée pour la recherche sémantique.
- **Premier démarrage :** plusieurs minutes (construction des images et téléchargement des modèles PaddleOCR). Les démarrages suivants sont immédiats : les embeddings déjà calculés sont réutilisés.
- **Un seul port publié** (5173) : un PostgreSQL ou un Redis déjà présent sur la machine ne crée aucun conflit.
- Arrêt : `docker compose down`. État des services : `docker compose ps`.

Déposer ensuite un avis (par exemple un PDF de `avis/` du jeu de données) avec **« Déposer un avis (PDF) »** : l'analyse démarre seule.

---

## Deux vues

Un sélecteur en haut à droite bascule entre les deux (`?mode=user` ou `?mode=dev` dans l'adresse).

| Vue utilisateur (par défaut) | Mode développeur |
| --- | --- |
| Pour le dirigeant ou le commercial. Les agents travaillent sous ses yeux (une carte par agent : ce qu'il fait, son résultat, son garde-fou), puis : décision, points bloquants, actions avant dépôt, points à vérifier, contradictions du dossier, marchés similaires, exigences, mémoire. | Pour inspecter chaque étape : texte OCR page par page avec les lignes surlignées, citations, runs de chaque agent (modèle, version du prompt, tentatives), détail des preuves de la qualification, relance agent par agent. |

---

## Architecture agentique

Cinq agents distincts, orchestrés explicitement par un graphe **LangGraph** dont l'état est sauvegardé dans PostgreSQL après chaque étape.

```mermaid
flowchart LR
    U["PDF déposé"] --> I["Lecture<br/>texte + OCR"]
    I --> E["Extractor<br/>GPT-4.1"]
    E --> Q["Qualifier<br/>règles + GPT-5.5 + RAG"]
    Q --> D{"Go ?"}
    D -->|"Go"| W["Writer<br/>GPT-4.1"]
    D -->|"No-Go / à vérifier"| H["👤 Question à l'humain<br/>(interrupt LangGraph)"]
    H -->|"poursuivre"| W
    H -->|"arrêter"| X["Fin"]
    W --> C["Compliance<br/>règles + GPT-5.5"]
    C -->|"section réparable<br/>(2 tours max)"| W
    C --> G{"Validation<br/>humaine"}
    G --> F["DOCX final figé"]
```

| Agent | Rôle | Ce que fait le modèle | Ce que vérifie le code |
| --- | --- | --- | --- |
| **Extractor** | Transforme les pages en exigences typées | GPT-4.1 lit 3 pages à la fois et propose des exigences avec page, citation exacte et niveau de confiance | Chaque citation doit exister mot pour mot sur la page citée ; sinon une relecture automatique, puis rejet. Aucune exigence sans citation vérifiée n'est enregistrée |
| **Qualifier** | Confronte les exigences au profil : Go / No-Go et blockers | GPT-5.5 juge seulement ce qu'aucune règle ne sait trancher, à partir de preuves retrouvées par RAG (pgvector) | Chiffre d'affaires, effectif, certifications, références par secteur, expérience du chef de projet et dates des attestations sont calculés en code. Une source non autorisée ramène le verdict à « inconnu ». **La décision est toujours calculée par le code** |
| **Writer** | Rédige le mémoire section par section | GPT-4.1 rédige 7 sections à partir de preuves internes identifiées | Nettoyage et validation en code : chiffres absents des preuves, références inventées, profils non couverts, phrases vagues. Une correction automatique, puis la section passe « à revoir ». Un manque est marqué **« à compléter »**, jamais inventé |
| **Compliance** | Relit le livrable contre la checklist | GPT-5.5 cherche contradictions avec l'avis, affirmations non prouvées, réponses évasives | Une citation du modèle doit exister dans la section. Pièces manquantes, exigences non couvertes et marqueurs « à compléter » sont contrôlés en code. **La validation est refusée tant qu'un point bloquant reste ouvert** |
| **Orchestrator** | Planifie, relance, escalade | — | Relance automatique des erreurs passagères (pas des erreurs définitives : PDF endommagé, clé refusée), reprise après panne depuis le dernier checkpoint, question à l'humain avant d'écrire un mémoire No-Go |

**Mémoire et révision :** une section corrigée par l'humain est protégée (jamais réécrite par un agent) et ses corrections sont transmises au Writer pour les sections suivantes. Chaque version précédente est conservée.

### Le bon modèle au bon endroit

Conformément aux consignes Numeos : **GPT-4.1** pour le volume (extraction, rédaction) ; **GPT-5.5** seulement là où le raisonnement compte (jugement des preuves, relecture de conformité, recherche de contradictions) ; **embedder-small-3** (512 dimensions) calculé une fois et stocké dans pgvector. Les réponses déterministes de l'Extractor et du Qualifier sont **mises en cache dans Redis** (une requalification passe de 20 s à 1 s), les sorties sont plafonnées (`max_tokens`, `max_completion_tokens`) et chaque boucle d'agent a une condition d'arrêt (2 tentatives au plus).

---

## Traçabilité et garde-fous

- **Chaque exigence** garde sa page et sa citation exacte ; un clic ouvre le PDF à la page, sur le passage.
- **Chaque paragraphe du mémoire** porte ses sources (référence client et année, CV, mémoire passé) ; un clic affiche la donnée utilisée.
- **Le modèle propose, le code décide :** dates, montants, comptages, certifications et décision Go / No-Go sont calculés en code.
- **Niveau de confiance affiché :** les exigences lues avec une confiance faible sont marquées « à vérifier » et laissées à l'humain.
- **Échecs explicites (EX-07) :** PDF protégé, endommagé, vide, trop lourd, entièrement scanné illisible, clé manquante ou refusée, moteur arrêté : chaque cas donne un message clair en français, sans erreur silencieuse ni résultat inventé. Les pages illisibles sont listées et le reste du document est traité.
- **Versions :** le brouillon DOCX porte toujours la mention « Document de travail » ; la version finale est figée au moment de la validation et téléchargeable séparément.

---

## Règles métier appliquées

Les règles ambiguës ont été tranchées avec les organisateurs (Discord, 19 septembre) et appliquées telles quelles :

| Situation | Classement |
| --- | --- |
| Chiffre d'affaires sous le seuil, certification exigée non détenue, nombre insuffisant de références dans le secteur, chef de projet sous l'expérience minimale | **Bloquant → No-Go** |
| Attestation expirée ou à renouveler, référence sans attestation de bonne exécution | **Point de vigilance** avec ses dates, pas un motif de No-Go |
| Autres profils de l'équipe ou effectif du CPS en dessous des exigences | **Risque** sur la note technique |

---

## Résultats mesurés

| Test | Résultat |
| --- | --- |
| 10 avis du jeu de données | **6 Go / 4 No-Go**, la répartition annoncée. No-Go : AO-002 (ISO 22301), AO-007 (chef de projet 12 ans pour 13 exigés), AO-008 (ISO 45001 et chef de projet), AO-010 (ISO 45001) |
| Scans AO-004 et AO-009 | Lus par OCR (PaddleOCR, repli Tesseract), cache Redis par page |
| CPS de 80 pages avec une certification éliminatoire page 47 et 3 pages scannées illisibles | 290 exigences, 0 citation invalide ; la page 47 remonte en tête des blockers et bascule en No-Go ; les 3 pages sont signalées comme non lues |
| Délai jusqu'à la décision (avis de 7 pages) | 37 à 57 secondes |
| Contradictions internes du CPS | 0 fausse alerte sur les 10 avis et le CPS de 80 pages ; 5 sur 5 trouvées sur un avis où 5 contradictions ont été plantées |
| Tests automatisés | 170 tests (`pnpm test`) |

### Scénarios du cahier des charges

| Scénario | Comportement |
| --- | --- |
| Exigence éliminatoire cachée page 47 | Classée éliminatoire, en tête des blockers, score No-Go |
| Trois pages scannées de mauvaise qualité | Le reste est traité, les pages non lues sont listées, aucune exigence inventée |
| Référence absente dans un secteur | Le Writer n'invente pas : la section est marquée « à compléter » |
| Correction humaine | Conservée, protégée, et réutilisée par le Writer dans les sections suivantes |

---

## Bonus

- **Contradictions internes du CPS :** le code compare les chiffres répétés dans le dossier (délai, cautionnement, estimation et bordereau, TVA, grille de notation, expérience du chef de projet, date de dépôt et séance). GPT-5.5 propose d'autres contradictions, gardées seulement si le code voit les deux valeurs incompatibles. Chacune affiche ses deux pages et une **question prête à envoyer au maître d'ouvrage**, reprise dans le DOCX.
- **Marchés similaires :** faute de base publique des marchés attribués, TenderPilot compare l'avis aux marchés déjà remportés par l'entreprise (secteur, maître d'ouvrage, objet proche par embeddings, récence) et situe sa taille et son délai : « 2 fois plus gros que votre plus gros marché similaire », « délai plus court que tous vos marchés similaires ».

---

## Choix techniques assumés

| Écart avec le socle proposé | Raison |
| --- | --- |
| **JavaScript + Zod** au lieu de TypeScript | Le cahier demande que « le typage serve de contrat entre les agents » : les schémas Zod de `packages/contracts` le font, et ils sont **vérifiés à l'exécution** sur chaque sortie de modèle, ce que des types TypeScript ne font pas |
| **7 services** au lieu de 5 | Les 5 attendus (web, api, worker, postgres, redis), plus `ocr` (PaddleOCR dans son conteneur, comme le demande le cahier) et `setup`, une tâche unique qui importe les données de l'entreprise |
| **pdfjs-dist** pour la couche texte | Même rôle que unpdf ou pdf-parse, avec en plus la position des lignes pour surligner la citation sur la page |
| **PaddleOCR puis Tesseract** | PaddleOCR lit mieux les scans dégradés ; Tesseract prend le relais si la qualité est insuffisante ; une page illisible est déclarée, jamais devinée |
| **GPT-4.1 via le client Azure** | C'est la forme de l'accès GPT-4.1 fourni par Numeos (`AZURE_OPENAI_*`) ; GPT-5.5 et les embeddings passent par l'endpoint compatible OpenAI (`LLM_URL`) |

**Pile :** React 18 + Vite, Node.js + Fastify, LangGraph (`@langchain/langgraph`, checkpointer Postgres), PostgreSQL 16 + pgvector, Redis 7 + BullMQ, export DOCX avec `docx`, Docker Compose.

---

## Structure du dépôt

```text
apps/
  web/                 Interface React (vue utilisateur + mode développeur), servie par nginx
  api/                 API Fastify : dépôt, résultats, revue, export DOCX
  worker/              Exécution des agents et de l'Orchestrator (files BullMQ)
packages/
  agents/              Extractor, Qualifier, Writer, Compliance, Orchestrator, prompts, règles
  contracts/           Schémas Zod partagés entre les agents
  database/            Migrations SQL, repositories, import du jeu de données
  document-processing/ Extraction PDF, OCR, cache Redis par page
services/ocr/          Service PaddleOCR (Python)
data/organizer/dataset Données fictives de l'entreprise (profil, références, CV, attestations, mémoires)
docs/                  Documentation détaillée (liens ci-dessous)
```

---

## Développement

```bash
pnpm install
pnpm infra:up          # postgres, redis et ocr, ports publiés via docker-compose.dev.yml
pnpm db:seed && pnpm rag:index
pnpm dev:api           # puis, dans deux autres terminaux : pnpm dev:worker, pnpm dev:web
pnpm test              # 170 tests
```

---

## Limites connues

- Documents en français uniquement (le bilingue arabe est un bonus non traité).
- Pas de base publique des marchés attribués : la comparaison porte sur l'historique de l'entreprise.
- Un seul profil d'entreprise ; l'authentification et le multi-utilisateur sont hors périmètre.
- Export DOCX (le cahier accepte DOCX ou PDF).
- Un scan très dégradé est signalé comme illisible plutôt que lu approximativement.

---

## Documentation

- [Comment fonctionne TenderPilot](docs/HOW_TENDERPILOT_WORKS.md) : ce que chaque agent voit, fait, et qui le vérifie, en diagrammes.
- [Livrable de compréhension métier](docs/LIVRABLE_COMPREHENSION_METIER.md) ([PDF](docs/LIVRABLE_COMPREHENSION_METIER.pdf)).
- Détail par agent : [Extractor](docs/AI_PHASE_A_WORKFLOW.md) · [RAG](docs/AI_PHASE_B1_RAG_WORKFLOW.md) · [Qualifier](docs/AI_PHASE_B2_QUALIFIER_WORKFLOW.md) · [Writer](docs/AI_PHASE_C_WRITER_WORKFLOW.md) · [Compliance](docs/AI_PHASE_D_COMPLIANCE_WORKFLOW.md) · [Orchestrator](docs/AI_PHASE_E_ORCHESTRATOR_WORKFLOW.md).
- [Audit des règles du Qualifier](docs/AUDIT_QUALIFIER_CORRECTIONS.md) · [Diagrammes](docs/WORKFLOW_DIAGRAMS.md) · [Démarrage développeur](docs/GETTING_STARTED.md) · [Conventions Git](docs/GIT_WORKFLOW.md).
