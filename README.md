# TenderPilot

**Une équipe d'agents qui lit un appel d'offres public marocain, dit en moins d'une minute si l'entreprise peut y répondre, et prépare un mémoire technique dont chaque phrase est traçable.**

Hackathon Numeos Technology × ESISA 2026 — Sujet 01.

🎬 **Vidéo de démonstration (2 min)** : https://drive.google.com/file/d/1jaVUlnk8bsDwlv-PravbsGCcSOG0Q4MB/view?usp=drive_link

---

## Le problème

Une PME marocaine qui veut répondre à un appel d'offres doit lire un CPS de 60 à 100 pages, en extraire les exigences, vérifier qu'elle est éligible, rassembler un dossier administratif, puis rédiger un mémoire technique : **trois à cinq jours-homme par dossier**. La plupart ne répondent pas, ou sont écartées sur un vice de forme : une attestation manquante, une exigence éliminatoire non vue.

TenderPilot livre un dossier à 80 % dont l'humain ne fait plus que l'arbitrage :

1. une **matrice de conformité** : chaque exigence typée (éliminatoire, obligatoire, optionnelle), avec sa page source ouverte en un clic ;
2. une **décision Go / No-Go argumentée**, les points bloquants en premier ;
3. un **brouillon de mémoire technique** qui cite les références réelles de l'entreprise, exportable en DOCX ;
4. une **interface de revue** où l'humain valide ou corrige chaque section, et où la correction est conservée.

---

## Démarrage avec Docker

**Prérequis :** Git, et Docker Desktop démarré (Docker Compose v2.24 ou plus récent).
Rien d'autre à installer : ni Node, ni PostgreSQL, ni Python.

### 1. Récupérer le dépôt

```bash
git clone <ce dépôt> tenderpilot
```

```bash
cd tenderpilot
```

### 2. Créer le fichier `.env`

```bash
cp .env.example .env
```

Sous PowerShell : `Copy-Item .env.example .env`

Renseigner ensuite les deux blocs fournis par Numeos :

| Variable | Sert à |
| --- | --- |
| `LLM_URL`, `LLM_API_KEY` | GPT-5.5 (raisonnement) et les embeddings, via l'endpoint compatible OpenAI |
| `AZURE_OPENAI_API_KEY`, `AZURE_OPENAI_ENDPOINT` | GPT-4.1 (extraction et rédaction) |

**Aucune clé n'est versionnée** : `.env` est ignoré par Git, et `.env.example` ne contient que des champs vides. Sans `.env`, l'application démarre quand même : un bandeau rouge nomme les variables manquantes et toute analyse lancée explique laquelle manque, au lieu d'échouer en silence.

### 3. Démarrer

```bash
docker compose up --build
```

Sept services démarrent dans l'ordre : `postgres`, `redis`, `ocr`, `api`, `worker`, `setup` (import et indexation du profil entreprise, une seule fois) et `web`.

**Le premier démarrage prend plusieurs minutes** : construction des images et téléchargement des modèles PaddleOCR. Les suivants sont immédiats — les embeddings déjà calculés sont réutilisés.

### 4. Ouvrir l'application

**http://localhost:5173**

Le port 5173 est le **seul port publié** : un PostgreSQL ou un Redis déjà présent sur la machine ne crée aucun conflit. S'il est occupé, changer `WEB_PORT` dans `.env`.

### 5. Vérifier que tout tourne

```bash
docker compose ps
```

```bash
curl http://localhost:5173/api/health
```

La réponse attendue : `{"status":"ok","services":{"api":"ok","postgres":"ok","redis":"ok","ocr":"ok"},"ai":{"status":"ok","missing":[]}}`.
Le pied de la barre latérale affiche le même état en continu (« Tous les services répondent »), et passe à l'orange ou au rouge si un service tombe ou si une clé manque.

### 6. Analyser un avis

**« Déposer un avis (PDF) »**, ou glisser le PDF sur la page d'accueil. Prendre par exemple un fichier de `avis/` du jeu de données. L'analyse démarre seule : les cinq agents travaillent sous vos yeux, puis la décision s'affiche.

### Commandes utiles

| Besoin | Commande |
| --- | --- |
| Arrêter | `docker compose down` |
| Arrêter **et effacer les données** (repartir de zéro) | `docker compose down -v` |
| Suivre les journaux | `docker compose logs -f api worker` |
| Reconstruire un seul service | `docker compose up -d --build web` |
| État des conteneurs | `docker compose ps` |

### Le jeu de données

Rien à copier pour la partie entreprise : le profil fictif (24 références, 14 CV, 4 attestations, 2 mémoires déjà rendus) est versionné dans `data/organizer/dataset/` et importé automatiquement par le service `setup`, puis indexé pour la recherche sémantique. Les avis d'appel d'offres, eux, ne sont pas versionnés : déposez ceux de votre choix depuis l'interface.

---

## Deux vues

Un sélecteur en haut à droite bascule entre les deux (`?mode=user` ou `?mode=dev` dans l'adresse).

| Vue utilisateur (par défaut) | Mode développeur |
| --- | --- |
| Pour le dirigeant ou le commercial. La décision Go / No-Go est affichée en grand, dans sa couleur, au-dessus de tous les onglets. Les agents travaillent sous ses yeux : une carte par agent avec son état, ses résultats mesurés et son garde-fou, et un **journal d'exécution** par agent (modèle réel, version du prompt, durée, compteurs du run). Puis : points bloquants en premier, actions avant dépôt, points à vérifier, contradictions du dossier, marchés similaires, exigences, mémoire. | Pour inspecter chaque étape : barre d'état des services, texte page par page avec les lignes surlignées, citations, runs de chaque agent (modèle, version du prompt, tentatives), détail des preuves de la qualification, console RAG, relance agent par agent. |

**Aucun chiffre affiché n'est écrit en dur.** Chaque compteur des cartes d'agents et des journaux d'exécution est lu dans le run enregistré en base : si un agent n'a pas tourné, la carte ne montre pas de résultat, elle le dit.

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

- **Chaque exigence** garde sa page et sa citation exacte ; un clic ouvre la page source avec le passage **surligné en jaune**, quelle que soit la nature de la page : encadré sur le scan quand elle a été lue par OCR (un polygone par ligne), surligné dans le texte extrait quand elle a une couche texte. Le PDF d'origine reste affiché à côté.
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
| Tests automatisés | 174 tests (`pnpm test`) |

### Scénarios du cahier des charges

| Scénario | Comportement |
| --- | --- |
| Exigence éliminatoire cachée page 47 | Classée éliminatoire, en tête des blockers, score No-Go |
| Trois pages scannées de mauvaise qualité | Le reste est traité, les pages non lues sont listées, aucune exigence inventée |
| Référence absente dans un secteur | Le Writer n'invente pas : la section est marquée « à compléter » |
| Correction humaine | Conservée, protégée, et réutilisée par le Writer dans les sections suivantes |

### Démonstration en direct

Le profil entreprise n'est pas figé : il se corrige depuis l'interface, et la décision suit.

1. **AO-2026-002** est **No-Go** : le dossier exige la certification ISO 22301, que l'entreprise ne détient pas. Le point bloquant est en tête, avec sa page source.
2. Ouvrir **Profil entreprise**, ajouter `ISO 22301:2019` aux certifications détenues (bouton « ＋ Ajouter »). Le bandeau confirme l'enregistrement et rappelle de relancer l'analyse.
3. Revenir sur AO-2026-002, **« Relancer l'analyse »** : la décision bascule en **Go**, sans point bloquant.
4. Retirer la certification (le « × » du chip) pour revenir au jeu de données d'origine et retrouver la répartition 6 / 4.

La même manipulation fonctionne avec un CV : ajouter un chef de projet de 13 ans fait basculer **AO-2026-007** en Go.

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
pnpm test              # 174 tests
```

---

## Limites connues

- Documents en français uniquement (le bilingue arabe est un bonus non traité).
- Pas de base publique des marchés attribués : la comparaison porte sur l'historique de l'entreprise.
- Un seul profil d'entreprise ; l'authentification et le multi-utilisateur sont hors périmètre.
- Export DOCX (le cahier accepte DOCX ou PDF).
- Un scan très dégradé est signalé comme illisible plutôt que lu approximativement.
- Les quatre attestations administratives se corrigent (dates) mais ne s'ajoutent ni ne se suppriment depuis l'interface ; références, CV, certifications, secteurs et mémoires passés, eux, s'ajoutent, se modifient et se suppriment.
- Un avis déposé ne se supprime pas depuis l'interface : le filtre de la barre latérale sert à retrouver un dossier dans une longue liste.

---

## Documentation

- [Comment fonctionne TenderPilot](docs/HOW_TENDERPILOT_WORKS.md) : ce que chaque agent voit, fait, et qui le vérifie, en diagrammes.
- [Livrable de compréhension métier](docs/LIVRABLE_COMPREHENSION_METIER.md) ([PDF](docs/LIVRABLE_COMPREHENSION_METIER.pdf)).
- Détail par agent : [Extractor](docs/AI_PHASE_A_WORKFLOW.md) · [RAG](docs/AI_PHASE_B1_RAG_WORKFLOW.md) · [Qualifier](docs/AI_PHASE_B2_QUALIFIER_WORKFLOW.md) · [Writer](docs/AI_PHASE_C_WRITER_WORKFLOW.md) · [Compliance](docs/AI_PHASE_D_COMPLIANCE_WORKFLOW.md) · [Orchestrator](docs/AI_PHASE_E_ORCHESTRATOR_WORKFLOW.md).
- [Audit des règles du Qualifier](docs/AUDIT_QUALIFIER_CORRECTIONS.md) · [Diagrammes](docs/WORKFLOW_DIAGRAMS.md) · [Démarrage développeur](docs/GETTING_STARTED.md) · [Conventions Git](docs/GIT_WORKFLOW.md).
