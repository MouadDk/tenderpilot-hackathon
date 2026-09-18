# TenderPilot
## Rapport de cadrage, architecture et choix de conception

**Hackathon Numeos Technology × ESISA - Sujet 01**

**Checkpoint de conception - 18 septembre 2026**

**Equipe : TenderPilot**
**Version : 2.0 - document de travail soumis a revue**

---

## Statut du document

Ce rapport explique notre compréhension du problème, la réponse produit envisagée, l'architecture retenue, les choix techniques et la trajectoire de livraison. Il sert de checkpoint entre la phase d'ingestion documentaire, désormais validée, et le démarrage des agents d'intelligence artificielle.

Le document distingue systématiquement :

- ce qui est demandé par le cahier des charges ;
- ce qui est déjà implémenté et vérifié ;
- ce qui reste à construire ;
- les garde-fous qui permettront au système de rester vérifiable.

## Résumé exécutif

Une PME marocaine doit aujourd'hui lire un dossier de consultation volumineux, identifier les conditions éliminatoires, vérifier ses propres preuves, puis rédiger un mémoire technique. Le cahier des charges estime cette charge à trois à cinq jours-homme par dossier. Une exigence oubliée, une attestation expirée ou une référence inventée peut invalider toute la réponse.

TenderPilot répond à ce problème avec une chaîne de traitement traçable plutôt qu'avec un chatbot unique. Le PDF est d'abord conservé, découpé page par page et lu par extraction native ou OCR. Un **Extractor** transforme ensuite le texte en exigences structurées et citées. Un **Qualifier** confronte ces exigences aux données réelles de l'entreprise et calcule une décision Go / No-Go. Un **Writer** prépare le mémoire technique sans inventer de preuves. Un **Compliance Agent** vérifie le dossier final. Un **Orchestrator** contrôle les transitions, les reprises et les demandes d'arbitrage humain.

Notre principe directeur est simple : **aucune conclusion importante ne doit être acceptée sans une preuve consultable**. Une exigence doit pointer vers une page et un extrait exact. Une conformité doit pointer vers un document, un membre d'équipe ou une référence interne. Une information absente doit produire `unknown` ou `needs_review`, jamais une affirmation rassurante mais invérifiable.

Le premier jalon est opérationnel : les dix dossiers fournis ont été ingérés, soit 64 pages au total, dont huit pages scannées traitées par OCR. Le profil de l'entreprise, ses 24 références, ses 14 collaborateurs, ses quatre attestations et ses deux anciens mémoires sont stockés dans PostgreSQL. Le prochain jalon consiste à construire l'Extractor, la validation des citations, les embeddings, puis le Qualifier.

---

# 1. Lecture du sujet et problématique métier

## 1.1 Le travail réel à assister

Le cahier des charges décrit un responsable commercial ou un dirigeant de PME de 20 à 200 personnes, non spécialiste du droit des marchés publics, qui traite plusieurs appels d'offres chaque mois. Son travail ne consiste pas seulement à résumer un document. Il doit :

1. comprendre le dossier de consultation ;
2. retrouver les exigences obligatoires et éliminatoires ;
3. contrôler l'éligibilité de l'entreprise ;
4. identifier les pièces administratives manquantes ou expirées ;
5. sélectionner des références et profils réellement pertinents ;
6. rédiger un mémoire technique adapté ;
7. relire le dossier avant dépôt.

Ces tâches combinent lecture documentaire, calcul, recherche de preuves, rédaction et contrôle. Elles ne peuvent pas être confiées à un seul prompt sans rendre le raisonnement opaque et fragile.

## 1.2 Pourquoi le problème est difficile

Les informations utiles sont dispersées entre l'avis, le règlement de consultation, le CPS, les bordereaux et les grilles d'évaluation. Certaines pages sont des images sans couche texte. Les formulations métier sont variables. Enfin, une réponse correcte dépend autant du dossier externe que de la connaissance interne de l'entreprise.

Trois risques dominent :

- **le risque d'omission**, lorsqu'une exigence discrète n'est pas extraite ;
- **le risque d'invention**, lorsque le système affirme disposer d'une preuve inexistante ;
- **le risque de fausse conformité**, lorsqu'une règle de date, de montant ou de certification est mal calculée.

## 1.3 La valeur recherchée

TenderPilot ne remplace pas la décision humaine. Il réduit le temps nécessaire pour construire une décision vérifiable et un premier dossier exploitable. La promesse visée par le sujet est :

- une première qualification en quelques minutes ;
- les bloqueurs visibles avant la rédaction ;
- un dossier préparé à environ 80 % ;
- un humain qui valide, corrige et assume la réponse finale.

---

# 2. Notre réponse à la problématique

## 2.1 Une chaîne de preuves

Nous transformons le problème en une suite d'objets structurés :

`PDF -> TenderPage -> Requirement -> EvidenceMatch -> Qualification -> Proposal -> ComplianceFinding`

Chaque transition est enregistrée. Cette séparation permet de relancer une étape sans refaire tout le dossier, de tester chaque responsabilité et de montrer au jury comment une conclusion a été obtenue.

## 2.2 Une décision avant la rédaction

Le système ne commence pas par générer un mémoire. Il commence par décider si l'entreprise peut répondre. Les critères financiers, les dates et les seuils sont évalués par du code déterministe. Le modèle de langage intervient pour comprendre une formulation, classer une exigence ou expliquer une décision, sans remplacer les calculs.

## 2.3 Une IA encadrée par l'humain

L'utilisateur peut ouvrir la page source d'une exigence, consulter la preuve interne utilisée, corriger une section et verrouiller sa version. Si le système rencontre une page illisible, une preuve absente ou une ambiguïté, il suspend la conclusion concernée et demande une revue.

## 2.4 Périmètre du MVP

Le MVP couvre l'ingestion PDF, la matrice de conformité, la décision Go / No-Go, le brouillon de mémoire, la revue humaine et l'export. Il exclut l'authentification complexe, la soumission sur le portail officiel, la GED multi-acteurs et le workflow d'approbation avancé. Cette limite suit directement le cahier des charges et protège le temps du hackathon.

---

# 3. Réponse précise aux exigences du sujet

| Exigence | Réponse TenderPilot | Preuve ou critère d'acceptation | Statut au checkpoint |
| :--- | :--- | :--- | :--- |
| **EX-01** Déposer un avis PDF depuis l'interface | Téléversement multipart, contrôle MIME et signature PDF, hash SHA-256, stockage local ignoré par Git, file BullMQ | Un PDF apparaît dans l'interface, reçoit un identifiant et termine en `ready` ou `needs_review` | **Implémenté et testé** |
| **EX-02** Afficher une matrice d'exigences typées | L'Extractor produira des `Requirement` classées `mandatory`, `optional` ou `eliminatory` | Chaque ligne contient catégorie, sévérité, confiance et état de revue | **A construire** |
| **EX-03** Citer la page source en un clic | Le texte et l'image de chaque `TenderPage` sont conservés ; la citation sera validée par recherche exacte ou normalisée | Le clic ouvre la bonne page et surligne ou affiche l'extrait | **Fondation prête, liaison à construire** |
| **EX-04** Produire un Go / No-Go justifié | Le Qualifier combinera règles déterministes, preuves internes et recherche sémantique | Score, décision, blockers, warnings, hypothèses et preuves liées | **A construire** |
| **EX-05** Générer et exporter un mémoire | Le Writer générera une section à la fois avec références autorisées ; export via `docx` puis PDF | Document structuré exportable sans référence inventée | **A construire** |
| **EX-06** Revue humaine et conservation | Chaque correction deviendra une `HumanRevision` prioritaire et non écrasable | Une section corrigée reste identique après une nouvelle exécution | **A construire** |
| **EX-07** Gérer explicitement l'échec | Etats `needs_review`, `unknown`, warnings OCR, historique d'extraction et erreurs visibles | Une page illisible ne produit aucune exigence présentée comme certaine | **Partiellement implémenté** |

Cette matrice sera conservée comme checklist de livraison. Une fonctionnalité n'est considérée terminée que lorsque son critère d'acceptation peut être démontré sur un fichier fourni et sur un cas inconnu.

---

# 4. Principes de conception

## 4.1 Traçabilité par construction

Le numéro de page est stocké dès l'extraction. Il ne sera jamais reconstruit après l'appel au modèle. Toute exigence contient `sourcePage` et `sourceExcerpt`. Le validateur refuse une citation qui ne peut pas être retrouvée dans le texte enregistré de la page.

## 4.2 Etats explicites

Les états métier sont `satisfied`, `not_satisfied`, `unknown` et `needs_review`. L'absence de preuve ne devient ni un succès ni un échec automatique. Elle reste visible comme incertitude.

## 4.3 Déterminisme pour les règles dures

Les dates, montants, moyennes de chiffre d'affaires, années d'expérience et nombres de références sont évalués en JavaScript et SQL. Par exemple, l'attestation CNSS expire le 24 avril 2026. Elle est valable pour un appel d'offres ouvert le 12 mars 2026, mais expirée pour un appel d'offres ouvert le 2 septembre 2026. Le statut dépend donc de la date du marché, pas d'une appréciation du LLM.

## 4.4 Séparation des responsabilités

Chaque agent possède un objectif, des entrées, une sortie Zod et des outils limités. L'Extractor ne décide pas de l'éligibilité. Le Writer ne crée pas une référence. Le Compliance Agent ne modifie pas silencieusement une correction humaine.

## 4.5 Dégradation honnête

PaddleOCR est le moteur principal. Tesseract constitue un repli automatique si Paddle est indisponible ou si la qualité est insuffisante. Si les deux résultats sont faibles, la page est marquée pour revue. Cette dégradation est une sortie métier, pas une erreur cachée.

---

# 5. Architecture fonctionnelle et technique

## 5.1 Vue d'ensemble

```mermaid
flowchart TB
    U[Utilisateur React] --> API[API Fastify]
    API --> PG[(PostgreSQL + pgvector)]
    API --> Q[Redis + BullMQ]
    Q --> W[Worker documentaire]
    W --> PDF[PDF.js]
    W --> PO[PaddleOCR]
    W --> TS[Tesseract fallback]
    PG --> OR[Orchestrateur LangGraph]
    OR --> EX[Extractor]
    EX --> QU[Qualifier]
    QU --> WR[Writer]
    WR --> CO[Compliance]
    CO --> OR
    OR --> API
```

## 5.2 Responsabilité des composants

| Composant | Responsabilité | Données principales |
| :--- | :--- | :--- |
| **Web React** | Téléversement, progression, miroir PDF/texte, matrice, Go / No-Go, revue | Etat d'interface uniquement |
| **API Fastify** | Validation des requêtes, accès métier, streaming des fichiers, exposition REST | Métadonnées et contrats Zod |
| **Worker BullMQ** | Extraction asynchrone, rendu des pages, OCR, futurs travaux longs | Jobs Redis, `ExtractionRun` |
| **PostgreSQL 16** | Source de vérité durable | Appels d'offres, pages, exigences, preuves, décisions, propositions |
| **pgvector** | Recherche sémantique dans les références et anciens mémoires | Chunks et embeddings |
| **Redis 7** | Files de travaux, progression, cache OCR et LLM | Données temporaires et idempotentes |
| **Service PaddleOCR** | OCR principal local sur CPU | Image PNG vers texte et confiance |
| **Tesseract.js** | OCR de secours dans le worker | Image PNG vers texte et confiance |
| **LangGraph** | Graphe agentique, reprises, checkpoints et escalades | Etat du dossier et transitions |
| **Endpoint Numeos** | Modèles compatibles OpenAI | Réponses structurées et embeddings |

## 5.3 Cycle d'un dossier

1. Le PDF est vérifié, hashé et enregistré.
2. Un job BullMQ est créé avec l'identifiant du dossier.
3. PDF.js extrait la couche texte page par page.
4. Une page sans texte suffisant est rendue en image puis envoyée à PaddleOCR.
5. Si nécessaire, Tesseract est exécuté et le meilleur résultat est conservé.
6. Chaque page est persistée avec sa méthode, sa confiance et ses avertissements.
7. L'Orchestrator lance l'Extractor sur des lots de pages.
8. Les citations produites sont vérifiées avant persistance.
9. Le Qualifier récupère les preuves internes et exécute les règles déterministes.
10. Après décision humaine, le Writer et le Compliance Agent préparent le livrable.

---

# 6. Architecture agentique

## 6.1 Graphe cible

```mermaid
flowchart LR
    TP[TenderPage] --> EX[Extractor]
    EX -->|Requirement| CV[Validateur de citations]
    CV --> QU[Qualifier]
    KB[Profil + RAG entreprise] --> QU
    QU -->|Qualification| H{Décision humaine}
    H -->|Go| WR[Writer]
    H -->|No-Go| END[Rapport de décision]
    WR --> CO[Compliance]
    CO -->|réparable| WR
    CO -->|valide| EXP[Export DOCX / PDF]
    CO -->|arbitrage| H
```

## 6.2 Les cinq agents

| Agent | Mission | Modèle envisagé | Entrée | Sortie et garde-fou |
| :--- | :--- | :--- | :--- | :--- |
| **Extractor** | Transformer les pages en exigences exhaustives | GPT-4.1 pour le volume et les sorties structurées | `TenderPage[]` | `Requirement[]`; chaque citation est contrôlée hors LLM |
| **Qualifier** | Relier exigences et preuves, calculer le Go / No-Go | GPT-5.5 pour le raisonnement + embeddings pour la recherche | Exigences, profil, preuves récupérées | `Qualification` et `EvidenceMatch[]`; règles dures recalculées en code |
| **Writer** | Rédiger section par section | GPT-5.5 pour la synthèse longue | Qualification, plan, preuves autorisées | `ProposalSection`; identifiants de preuves obligatoires |
| **Compliance** | Contrôler exhaustivité, contradictions et pièces | GPT-5.5 ou GPT-4.1 selon les évaluations | Proposition, exigences, checklist | `ComplianceFinding[]`; aucune validation si un blocker reste ouvert |
| **Orchestrator** | Planifier, reprendre, checkpoint et escalader | LangGraph, avec décisions principalement déterministes | Etat complet du dossier | Transition explicite; limite de reprises; passage humain obligatoire |

L'Orchestrator est compté comme agent fonctionnel même si plusieurs de ses décisions restent déterministes. Son rôle est essentiel pour rendre la profondeur agentique visible et testable.

## 6.3 Stratégie de prompts

Les prompts seront versionnés dans le dépôt. Ils rappelleront le rôle unique de l'agent, le schéma attendu, les outils autorisés et les cas de refus. Les sorties seront demandées en JSON structuré, puis validées par Zod. Une sortie invalide pourra être réparée une fois ; après la limite de reprise, le dossier passera à `needs_review`.

## 6.4 Mémoire et checkpoints

PostgreSQL conservera l'état durable du graphe, les appels de modèles, les versions de prompts et les décisions. Redis conservera les files et caches temporaires. Une relance après interruption doit reprendre au dernier noeud validé sans répéter l'OCR ou écraser une correction humaine.

---

# 7. Données, RAG et preuves internes

## 7.1 Référentiel entreprise disponible

Le jeu de données fournit déjà :

- le profil d'ATLAS DIGITAL SERVICES SARL, ICE `001987654000073` ;
- 24 projets de référence ;
- 14 membres d'équipe ;
- quatre attestations administratives ;
- deux anciens mémoires techniques.

Ces données sont importées dynamiquement et exposées par l'API. Elles constituent la matière première du futur RAG, mais leur simple présence en base n'est pas encore un système RAG.

## 7.2 Pipeline RAG prévu

1. normaliser les textes et métadonnées ;
2. découper les anciens mémoires et descriptions en chunks cohérents ;
3. générer un embedding par chunk ;
4. stocker vecteur, source, type et identifiant dans pgvector ;
5. filtrer d'abord par contraintes structurées ;
6. classer ensuite par similarité sémantique ;
7. transmettre au modèle uniquement les preuves retenues ;
8. enregistrer les identifiants cités dans `EvidenceMatch`.

Le RAG ne décide pas qu'une exigence est satisfaite. Il propose des candidats. Le Qualifier doit encore vérifier les champs structurés et expliquer pourquoi la preuve correspond.

## 7.3 Validité temporelle

Une attestation n'est pas simplement « disponible » ou « expirée » de manière absolue. La qualification compare `issuedAt` et `expiresAt` avec la date exigée par le marché. Ce choix évite un faux No-Go sur un ancien marché et rend les décisions reproductibles.

---

# 8. Choix techniques et justifications

| Choix | Décision | Justification | Compromis assumé |
| :--- | :--- | :--- | :--- |
| **Langage** | JavaScript ES modules + JSDoc + Zod | Respect du choix de l'équipe, langage unique, contrats d'exécution stricts | Moins de garanties statiques que TypeScript ; compensé par Zod, tests et checks |
| **Frontend** | React 18 + Vite | SPA rapide à développer, adaptée à la revue interactive | L'interface reste sobre conformément au sujet |
| **API** | Fastify | Performant, schéma clair, multipart et injection de tests | Espace de travail unique pour le MVP |
| **Base** | PostgreSQL 16 + pgvector | Données relationnelles, transactions, recherche vectorielle, futur checkpointer | Les embeddings et index restent à implémenter |
| **Asynchrone** | Redis 7 + BullMQ | OCR et appels LLM hors requête HTTP, retries et progression | Cache OCR/LLM encore à terminer |
| **PDF natif** | PDF.js | Extraction page par page et rendu en images avec Node.js | La qualité dépend de la couche texte du document |
| **OCR principal** | PaddleOCR CPU en conteneur | Très bonne qualité observée sur les deux scans fournis, coût cloud nul | Service supplémentaire dans Compose |
| **OCR de repli** | Tesseract.js | Fonctionne localement si Paddle est indisponible ou faible | Plus lent et généralement moins précis |
| **Orchestration** | LangGraph JS | Graphe lisible, checkpoints, reprises et boucle de conformité | Pas encore intégré au checkpoint actuel |
| **Modèles** | Endpoint Numeos compatible OpenAI | Portabilité, quota fourni, séparation modèles volume/raisonnement | Dépendance au quota et à la disponibilité réseau |
| **Exports** | Librairie `docx`, puis conversion PDF | Livrable éditable et partageable | A construire après le Writer |
| **Déploiement** | Docker Compose | Reproductibilité attendue par le jury | Web, API et worker doivent encore être conteneurisés |

---

# 9. Fiabilité, sécurité et garde-fous

## 9.1 Garde-fous documentaires

- hash SHA-256 pour éviter les traitements en double ;
- contrôle de la signature `%PDF-` en plus du MIME ;
- limite de taille à 50 Mo ;
- chemins de fichiers confinés dans le workspace ;
- conservation de la page, de la méthode d'extraction et de la confiance ;
- avertissements explicites pour les pages OCR ou illisibles.

## 9.2 Garde-fous agentiques

- validation Zod de chaque sortie ;
- validation déterministe des citations ;
- preuves internes identifiées par ID ;
- limites de tentatives et escalade humaine ;
- journalisation du modèle, de la version du prompt et du coût ;
- impossibilité d'écraser une révision humaine ;
- décision No-Go obligatoire si un blocker éliminatoire est confirmé.

## 9.3 Secrets et données

Les clés sont placées dans `.env`, jamais dans Git. `.env.example` documente seulement les noms attendus. Les données du challenge, les uploads, les images de pages et les résultats générés restent ignorés lorsque les droits de redistribution ne sont pas établis.

## 9.4 Observabilité

Chaque dossier doit exposer son état courant : upload, extraction, OCR, analyse, qualification, rédaction, conformité ou revue humaine. Les erreurs techniques et les incertitudes métier sont séparées afin que l'utilisateur sache s'il faut relancer un service ou prendre une décision.

---

# 10. Etat réel du projet au checkpoint

## 10.1 Réalisations validées

- workspace pnpm en JavaScript avec contrats Zod partagés ;
- PostgreSQL 16 avec pgvector, Redis 7 et PaddleOCR sous Docker ;
- upload PDF, SHA-256, détection des doublons et stockage local ;
- file BullMQ et worker d'extraction ;
- extraction PDF page par page ;
- double OCR avec sélection du meilleur résultat ;
- interface miroir PDF / texte avec navigation synchronisée ;
- import dynamique du référentiel entreprise ;
- endpoints REST pour profil, documents, références et équipe ;
- migrations et seed idempotent ;
- health check API, PostgreSQL, Redis et OCR.

## 10.2 Preuves mesurées

| Vérification | Résultat |
| :--- | :--- |
| Dossiers fournis traités | 10 sur 10 en état `ready` |
| Pages traitées | 64 |
| Pages avec couche texte | 56, confiance enregistrée `1.000` |
| Pages OCR | 8, confiance moyenne `0.968` |
| Repli Tesseract forcé sur un vrai scan | Accepté, 621 caractères, confiance `0.86`, score qualité `0.923` |
| Données entreprise | 1 profil, 6 documents, 24 références, 14 membres |
| Vérifications automatiques | 20 tests, checks syntaxiques et build frontend réussis |

## 10.3 Ecarts encore ouverts

Les éléments suivants ne doivent pas être présentés comme terminés :

- aucun agent LLM n'est encore branché ;
- LangGraph et son checkpointer PostgreSQL ne sont pas encore installés ;
- les exigences et appels LLM n'ont pas encore leurs tables ;
- les chunks, embeddings et index vectoriels ne sont pas encore créés ;
- le cache OCR/LLM Redis reste à implémenter ;
- la matrice, le Go / No-Go et la revue humaine restent à construire ;
- l'export DOCX/PDF n'existe pas encore ;
- `docker compose up` ne lance pas encore web, API et worker.

Cette liste est volontairement explicite : elle constitue le plan de travail du prochain checkpoint.

---

# 11. Expérience utilisateur cible

## 11.1 Ecran d'import

L'utilisateur dépose le PDF et suit une progression réelle. Une erreur de fichier, de service OCR ou de lecture doit être compréhensible sans ouvrir les logs.

## 11.2 Ecran de qualification

L'écran principal affiche en premier la décision, les blockers et les warnings. La matrice permet de filtrer par catégorie, sévérité et état. Un clic sur une exigence ouvre la page source et la preuve interne correspondante.

## 11.3 Ecran de rédaction

Le mémoire est présenté section par section. Chaque section expose les preuves utilisées, son statut et son historique. Une modification humaine devient la version prioritaire.

## 11.4 Ecran de conformité

Avant export, une checklist indique les exigences couvertes, les pièces présentes, les contradictions et les points qui exigent une décision humaine.

---

# 12. Risques et réponses prévues

| Risque | Impact | Réponse |
| :--- | :--- | :--- |
| Citation inventée ou légèrement reformulée | Perte de traçabilité | Validation exacte/normalisée et rejet avant persistance |
| Exigence manquée sur une page dense | Faux Go | Extraction par lots, seconde passe ciblée et évaluation sur jeu de contrôle |
| OCR faible | Texte erroné | Double moteur, score qualité, image conservée et revue humaine |
| Mauvaise preuve RAG | Fausse conformité | Filtres structurés, IDs de source et décision séparée de la recherche |
| Boucle agentique infinie | Coût et blocage | Limite de reprises, timeout, checkpoint et escalade |
| Révision humaine écrasée | Perte de confiance | `HumanRevision` immuable et priorité explicite |
| Quota ou endpoint LLM indisponible | Démo interrompue | Cache, reprises, réponses déjà persistées et mode de démonstration préparé |
| Projet difficile à relancer | Echec au jury | Images Docker verrouillées, health checks et test depuis un clone propre |

---

# 13. Plan de réalisation des agents

## Etape A - Extractor traçable

1. créer les tables `requirements` et `llm_runs` ;
2. ajouter le client compatible OpenAI et la configuration des modèles ;
3. construire le prompt d'extraction GPT-4.1 ;
4. valider les sorties avec `RequirementSchema` ;
5. vérifier chaque extrait contre `TenderPage.text` ;
6. persister les exigences et afficher une première matrice ;
7. évaluer rappel, précision et citations sur les dix dossiers.

## Etape B - RAG entreprise

1. créer `company_chunks` avec une colonne `vector` ;
2. chunker références et anciens mémoires ;
3. générer les embeddings ;
4. tester la recherche hybride filtres + similarité ;
5. conserver les IDs et scores de chaque résultat.

## Etape C - Qualifier déterministe

1. implémenter les règles de dates, CA, effectif, certifications et références ;
2. relier les preuves aux exigences ;
3. utiliser GPT-5.5 pour expliquer les rapprochements sémantiques ;
4. calculer décision, score, blockers, warnings et hypothèses ;
5. afficher le Go / No-Go et permettre l'arbitrage humain.

## Etape D - Writer, revue et Compliance

1. générer un plan adapté au dossier ;
2. rédiger avec une liste fermée de preuves ;
3. stocker les révisions humaines ;
4. contrôler la couverture et les contradictions ;
5. boucler uniquement sur les sections réparables ;
6. exporter en DOCX et PDF.

## Etape E - Reproductibilité et démonstration

1. conteneuriser web, API et worker ;
2. ajouter cache OCR et LLM ;
3. tester `docker compose up` depuis un clone propre ;
4. préparer un scénario Go, un No-Go et une page illisible ;
5. enregistrer la vidéo de deux minutes.

---

# 14. Critères de réussite

Le projet sera considéré prêt lorsque :

- les sept exigences EX-01 à EX-07 sont démontrables depuis l'interface ;
- chaque exigence extraite possède une citation vérifiée ;
- chaque conformité possède une preuve interne ou un état d'incertitude ;
- une exigence éliminatoire non satisfaite force un No-Go ;
- une page illisible ne produit aucune affirmation certaine ;
- une correction humaine survit à toutes les relances ;
- le projet démarre sur une machine vierge avec Docker Compose ;
- la démonstration montre le raisonnement et la traçabilité, pas seulement le résultat final.

---

# Conclusion

Notre réflexion conduit à une architecture où l'IA intervient dans un cadre contrôlé. La valeur de TenderPilot ne vient pas seulement de la génération de texte ; elle vient de la capacité à relier un document difficile, des règles vérifiables, des preuves internes et une décision humaine.

Le premier checkpoint prouve que la base documentaire est fiable : tous les fichiers fournis sont lisibles, les scans disposent d'un repli OCR et les données de l'entreprise sont structurées. Le prochain checkpoint doit transformer cette base en décision métier avec l'Extractor, la validation des citations, le RAG et le Qualifier. Cette progression répond directement aux critères les plus lourds du jury : profondeur agentique, produit fonctionnel et garde-fous.

---

# Sources

1. Numeos Technology × ESISA, **Cahier des charges - Sujet 01 TenderPilot**, septembre 2026, document fourni aux participants.
2. Ministère de l'Economie et des Finances, [Réforme des marchés publics - décret n° 2-22-431 du 8 mars 2023](https://www.finances.gov.ma/fr/Pages/detail-actualite.aspx?fiche=7497).
3. Trésorerie Générale du Royaume, [Rapport d'activité 2020](https://www.tgr.gov.ma/wps/wcm/connect/6a1be314-4752-4792-a3ec-8f3f180f874c/Rapport%2BTGR%2B2020-publi%C3%A9.pdf?CACHEID=6a1be314-4752-4792-a3ec-8f3f180f874c&MOD=AJPERES), passages relatifs à l'accès des TPME à la commande publique et à la dématérialisation.
