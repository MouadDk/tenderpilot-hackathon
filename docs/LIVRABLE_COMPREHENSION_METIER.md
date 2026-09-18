# TenderPilot — Livrable de Compréhension Métier
## Le Problème, L'Utilisateur Cible et le Périmètre du Projet

**Événement :** Hackathon Numeos Technology × ESISA (17 – 19 septembre 2026)  
**Sujet 01 :** TenderPilot — *L'agent qui répond aux appels d'offres*  
**Date :** 18 septembre 2026  
**Auteurs :** Équipe TenderPilot  

---

## 1. Synthèse Exécutive

La commande publique au Maroc représente un levier économique majeur. Cependant, pour une Petite ou Moyenne Entreprise (PME), y participer relève du parcours du combattant : chaque dossier de consultation (DCE) peut comporter des dizaines, voire des centaines de pages administratives et techniques (Cahier des Prescriptions Spéciales - CPS, Règlement de Consultation - RC, bordereaux de prix, grilles de notation).

L'hypothèse métier retenue pour le hackathon estime que l'analyse d'un appel d'offres et la rédaction de l'offre technique peuvent exiger **3 à 5 jours-homme** de travail qualifié. Cette hypothèse devra être validée par des entretiens utilisateurs. Les PME se retrouvent face à un dilemme pénalisant : mobiliser des ressources stratégiques sans certitude de succès, ou renoncer à concourir. Les **vices de forme** et les **critères éliminatoires non détectés** constituent alors un risque direct de rejet.

**TenderPilot** est un assistant SaaS agentique conçu spécifiquement pour lever ce goulot d'étranglement :
1. **Comprendre et qualifier en 5 minutes :** Ingestion du dossier (PDF natif ou scan dégradé), extraction traçable des exigences et arbitrage instantané **Go / No-Go** avec mise en exergue des points bloquants.
2. **Accélérer la réponse à 80% :** Rédaction assistée d'un mémoire technique structuré, ancré rigoureusement sur les compétences, références réelles et attestations de l'entreprise.
3. **Garantir le contrôle humain et la fiabilité :** Traçabilité absolue à la page source (zéro hallucination permise), boucle de conformité stricte et interface d'arbitrage où l'humain valide ou modifie chaque section.

---

## 2. Le Problème Métier

### 2.1 Le contexte des marchés publics marocains
Répondre à un appel d'offres public au Maroc impose notamment le respect du décret n° 2-22-431 du 8 mars 2023 relatif aux marchés publics.[^1] Le dossier remis aux soumissionnaires est souvent volumineux, fragmenté et contraignant :
- **Documents multiples et dispersés :** Les règles du jeu sont réparties entre le Règlement de Consultation (RC), le Cahier des Prescriptions Spéciales (CPS), l'Avis de publication, le Bordereau des Prix Unitaires (BPU) et la Grille d'évaluation technique.
- **Pièges documentaires :** Une condition d'éligibilité financière peut figurer au RC, une exigence de certification spécifique (ex: ISO 27001) être enfouie à la page 47 du CPS, et un seuil d'expérience éliminatoire être mentionné uniquement dans le barème de notation.
- **Hétérogénéité des formats :** Beaucoup de dossiers publiés sont des scans papier sans couche texte (PDF image), parfois de qualité médiocre ou inclinés, nécessitant une reconnaissance optique (OCR) robuste.

La Trésorerie Générale du Royaume identifie par ailleurs l'accès des TPME à la commande publique et la dématérialisation parmi les axes d'inclusion économique et d'efficacité.[^2]

### 2.2 La fracture subie par les PME
Contrairement aux grandes entreprises ou multinationales qui disposent de départements juridiques et d'équipes d'avant-vente dédiées :
- **Coût d'opportunité disproportionné :** Passer 3 à 5 jours sur un dossier qui s'avère au final inéligible représente une perte sèche de plusieurs milliers de dirhams par dossier pour une structure de 20 à 200 personnes.
- **Élimination sur vice de forme :** Une attestation fiscale ou CNSS non conforme, une attestation de bonne fin manquante sur une référence clé, ou l'omission d'un livrable obligatoire entraîne l'élimination immédiate de l'offre avant même l'évaluation technique ou financière.
- **Asymétrie concurrentielle :** La capacité mensuelle à traiter plusieurs dossiers est une hypothèse à mesurer lors des entretiens utilisateurs ; une capacité limitée peut conduire une PME à renoncer à certains appels d'offres.

### 2.3 Pourquoi les IA généralistes et simples chatbots échouent
Tenter de résoudre ce problème avec un simple prompt sur ChatGPT ou un script basique expose l'entreprise à des risques fatals :
- **L'illusion du texte généré (Hallucination) :** Un LLM standard a tendance à « inventer » des références flatteuses ou à affirmer que l'entreprise détient une certification alors que ce n'est pas le cas. En droit public, cela relève de la fausse déclaration (faute éliminatoire et risque de poursuites).
- **L'absence de traçabilité :** Dire « vous êtes conforme » sans pouvoir pointer la ligne et le numéro de page exacte du CPS rend la vérification humaine impossible.
- **L'incapacité à coupler calcul déterministe et sémantique :** Une condition telle que *« Chiffre d'affaires moyen des 3 dernières années supérieur à 40 millions MAD »* relève d'une règle mathématique déterministe stricte ; elle ne doit pas être soumise à une approximation statistique d'un modèle de langage.
- **Le manque d'honnêteté intellectuelle :** Un outil d'IA classique tente de répondre coûte que coûte, même si une page est illisible, masquant ainsi des risques critiques pour le soumissionnaire.

---

## 3. L'Utilisateur Cible et les Personas

### 3.1 Persona Principal : Le Décideur / Responsable Commercial de PME
- **Identité :** Dirigeant, Directeur Général, ou Responsable Commercial / Avant-vente d'une PME marocaine de 20 à 200 collaborateurs (notamment dans les secteurs IT, ingénierie, conseil, services aux collectivités).
- **Volume d'activité :** Hypothèse de 2 à 10 dossiers d'appels d'offres par mois, à valider pendant la recherche utilisateur.
- **Compétences & Profil :** Connaît parfaitement son métier technique, ses équipes et ses réalisations, mais n'est pas juriste d'entreprise. Il maîtrise imparfaitement les arcanes de la commande publique.
- **Motivation première :** **Prendre une décision rapide et sécurisée.** Ne pas engager ses équipes sur un dossier perdu d'avance, et maximiser les chances de succès sur les dossiers pertinents.

### 3.2 La dynamique des rôles au sein de la PME

| Rôle | Attentes & Besoins critiques | Rôle dans TenderPilot |
| :--- | :--- | :--- |
| **Le Dirigeant (Décideur)** | • Décision Go/No-Go en moins de 5 minutes.<br>• Vue immédiate des points bloquants éliminatoires.<br>• Vision de la charge et de la faisabilité. | Arbitre final sur le statut Go/No-Go ; valide les risques résiduels. |
| **Le Responsable Avant-Vente** | • Extraction exhaustive et vérifiable des exigences.<br>• Accès en 1 clic à la page source du CPS pour contrôle visuel.<br>• Cartographie automatique des pièces administratives requises. | Pilote la matrice de conformité et confronte les exigences au profil de l'entreprise. |
| **Le Rédacteur de Mémoire** | • Élimination du syndrome de la page blanche.<br>• Premier jet complet (80%) reprenant fidèlement les CV, projets et compétences réelles.<br>• Liberté totale d'éditer et de retoucher chaque section. | Relecteur et éditeur actif dans l'interface de revue ; valide les sections une à une. |

### 3.3 User Stories Clés (Cahier des Charges)
1. *En tant que dirigeant de PME*, je veux déposer un avis d'appel d'offres en PDF et savoir en cinq minutes si l'entreprise est éligible, afin de ne pas engager trois jours de travail inutilement.
2. *En tant que responsable commercial*, je veux voir chaque exigence extraite associée à sa page source exacte, afin de vérifier par moi-même ce que l'agent a compris.
3. *En tant que rédacteur*, je veux un brouillon de mémoire technique qui cite nos références réelles et nos offres passées, sans rien inventer.
4. *En tant que dirigeant*, je veux que les conditions éliminatoires non remplies apparaissent en tête de liste des bloqueurs pour trancher le Go/No-Go sans ambiguïté.
5. *En tant qu'utilisateur*, je veux pouvoir modifier ou réécrire n'importe quelle section et avoir la garantie que ma correction sera conservée et respectée par les agents.

### 3.4 Scénarios d'Arbitrage et Cas Limites

| Scénario Terrain | Situation Réelle | Comportement Garanti par TenderPilot |
| :--- | :--- | :--- |
| **Exigence éliminatoire masquée** | Le CPS impose page 47 une certification ISO 27001 que la société ne possède pas. | L'agent Extractor isole l'exigence et la classe `eliminatory` ; le Qualifier bascule la recommandation en **No-Go** et affiche l'exigence en tête des bloqueurs. |
| **Pages scannées dégradées** | Deux pages du CPS sont issues d'un scan papier de mauvaise qualité (ex: bordereau des prix manuscrit ou tamponné). | Le pipeline OCR tente la double extraction (PaddleOCR puis Tesseract) ; si le score de qualité reste insuffisant, la page est explicitement déclarée `unreadable` avec alerte visible, sans aucune invention de contenu. |
| **Référence manquante** | L'appel d'offres exige 3 références de portail citoyen public, mais l'entreprise n'en compte que 2 avec attestation de bonne fin. | Le système ne génère aucune fausse référence ; il classe l'élément en `needs_review` / `not_satisfied` et invite l'humain à arbitrer ou proposer un groupement. |
| **Correction humaine prioritaire** | L'utilisateur retravaille la méthodologie proposée dans la section 2. | La modification humaine est enregistrée comme version faisant foi (`lastEditedBy: human`). Elle ne sera jamais écrasée par une réitération d'agent. |

---

## 4. Le Périmètre du Projet (Scope)

Afin de livrer un système fiable, démontrable et opérationnel lors du Hackathon, le périmètre a été scrupuleusement délimité entre les engagements indispensables (MVP), les garde-fous fondamentaux et les éléments hors périmètre assumés.

```mermaid
flowchart TD
    subgraph IN["PÉRIMÈTRE INCLUS (Cœur MVP & Fiabilité)"]
        direction TB
        A1["Ingestion PDF & Double OCR (Local & CPU)"]
        A2["Extraction structurée & Traçabilité Page/Extrait"]
        A3["Moteur d'Éligibilité Go / No-Go & Détection des Bloqueurs"]
        A4["Génération de Mémoire Technique ancré sur données réelles"]
        A5["Boucle de Conformité & Interface de Revue Humaine"]
        A6["Exportation finale DOCX / PDF"]
    end

    subgraph OUT["HORS PÉRIMÈTRE ASSUMÉ"]
        direction TB
        B1["Dépôt automatique sur le portail de marchés publics"]
        B2["Gestion des rôles et authentification multi-utilisateurs"]
        B3["GED collaborative complexe et signatures électroniques"]
        B4["Interface graphique cosmétique ou gadgets sans valeur métier"]
    end
```

### 4.1 Dans le périmètre (In-Scope — MVP Démontrable)

#### 1. Ingestion Documentaire & Résilience OCR
- Prise en charge des dossiers de consultation PDF réels (textes numériques natifs et scans intégraux comme AO-2026-004 et AO-2026-009).
- Pipeline d'extraction à double moteur : extraction de la couche texte native avec PDF.js, couplée à un OCR primaire local (PaddleOCR) et un moteur de repli automatique (Tesseract.js).
- Préservation rigoureuse du découpage par page et calcul d'empreinte cryptographique (SHA-256) pour garantir l'unicité et le cache de traitement.
- Gestion transparente des échecs : signalement clair des pages illisibles avec indice de confiance.

#### 2. Matrice d'Exigences & Traçabilité (Extractor Agent)
- Extraction exhaustive des exigences dispersées dans le dossier de consultation.
- Typage strict selon la sévérité : **obligatoire (`mandatory`)**, **optionnelle (`optional`)**, ou **éliminatoire (`eliminatory`)**.
- Catégorisation métier : administrative, financière, technique, références, équipe, calendrier.
- **Traçabilité intégrale :** Chaque exigence est formellement liée à son `sourcePage` et à son `sourceExcerpt` (extrait textuel exact présent dans le document source), consultable en 1 clic.

#### 3. Moteur d'Éligibilité & Décision Go/No-Go (Qualifier Agent)
- Confrontation des exigences au référentiel structuré de l'entreprise (profil, 24 références, 14 CVs, attestations disponibles).
- Approche hybride :
  - *Règles déterministes strictes :* Chiffre d'affaires minimum, dates de validité des attestations (fiscale, CNSS, RC), effectif global, certifications requises.
  - *Recherche sémantique vectorielle (pgvector) :* Adéquation entre les références passées de l'entreprise et l'objet du marché public.
- Production d'une qualification motivée : score chiffré, synthèse explicative, et liste prioritaire des points bloquants (`blockers`).
- Statuts explicites : `satisfied`, `not_satisfied`, `needs_review`, `unknown` (interdiction de forcer un faux positif).

#### 4. Rédaction Assistée du Mémoire Technique (Writer Agent)
- Génération section par section du mémoire technique (compréhension des besoins, méthodologie, organisation de l'équipe, références pertinentes).
- Ancrage strict sur les données réelles : l'agent ne peut citer que des références existantes et des profils réels issus de la base entreprise.
- Marquage automatique des sections nécessitant un apport humain (`needs_review`) si aucune preuve interne n'est disponible.

#### 5. Boucle de Révision et Contrôle Qualité (Compliance Agent)
- Vérification systématique de l'exhaustivité de la réponse face aux exigences du CPS.
- Contrôle de la présence des pièces administratives obligatoires.
- Détection des allégations non étayées ou contradictoires.
- Capacité à déclencher une régénération automatique de la section si le défaut est réparable par l'IA, ou à alerter l'utilisateur si un arbitrage est requis.

#### 6. Interface de Revue Humaine & Exportation
- Écran de revue permettant à l'utilisateur de valider, corriger ou réécrire chaque section.
- Sauvegarde inviolable des corrections humaines (`HumanRevision`).
- Exportation du mémoire technique complet au format **DOCX** (via la librairie native `docx`) et **PDF**.

#### 7. Reproductibilité & Déploiement Local
- Objectif de déploiement final : lancement complet en une seule commande via Docker Compose :
  - `web` (React 18 / Vite)
  - `api` (Fastify / Node.js 20)
  - `worker` (BullMQ / Redis)
  - `postgres` (PostgreSQL 16 + pgvector)
  - `redis` (Redis 7)
  - `ocr` (Service PaddleOCR CPU autonome)

---

### 4.2 Hors périmètre assumé (Out-of-Scope)

Conformément aux directives du cahier des charges et aux impératifs d'un hackathon de 48 heures, les éléments suivants sont **explicitement exclus** afin de concentrer 100% de l'effort sur la valeur métier et la profondeur agentique :
1. **Dépôt automatisé sur les plateformes officielles :** Le téléversement sur le portail des marchés publics (`marchespublics.gov.ma`) implique des exigences d'identité, de signature et de responsabilité qui doivent être vérifiées avec l'opérateur du portail ; l'automatisation du dépôt reste donc hors du MVP.
2. **Authentification complexe et gestion des rôles (RBAC) :** Pas de gestion multi-tenants complexe ni de granularité de droits d'accès avancée. L'application est présentée sous la forme d'un espace de travail fonctionnel dédié à l'entreprise candidate.
3. **Gestion Électronique de Documents (GED) multi-acteurs :** Pas de workflow d'approbation à N niveaux hiérarchiques ni d'annotation collaborative temps réel à la Google Docs.
4. **Design cosmétique superflu :** Aucun investissement sur des animations gadget ou des fioritures graphiques. L'interface vise la sobriété, l'efficacité opérationnelle et la clarté de la traçabilité pour le jury.

---

### 4.3 Les Règles de Fiabilité et d'Honnêteté Intellectuelle

Pour se démarquer devant le jury, TenderPilot applique 6 règles inviolables codées au cœur de son architecture :

1. **Règle du Lien Obligatoire :** Toute exigence affichée doit comporter son numéro de page et sa citation exacte. Un clic sur l'exigence affiche immédiatement la page correspondante du PDF.
2. **Règle de la Preuve Interne :** Le rédacteur ne peut déclarer une exigence satisfaite sans fournir l'identifiant précis d'une attestation, d'un CV ou d'une référence réelle de l'entreprise.
3. **Règle du Refus d'Invention :** Lorsqu'une information est absente ou incertaine, le système retourne l'état `needs_review` ou `unknown`. L'agent ne comble jamais un vide par une formule vague.
4. **Priorité au Déterminisme :** Les montants, dates, années d'expérience et certifications sont traités par du code déterministe (JavaScript + SQL), et non délégués à l'approximation du LLM.
5. **Transparence sur la Dégradation :** Si une page scannée est illisible ou tronquée, l'application le déclare ouvertement et stoppe l'extrapolation.
6. **Inviolabilité de l'Édition Humaine :** Dès qu'un utilisateur humain édite une section de texte, celle-ci devient intouchable pour les agents.

---

### 4.4 Bonus et Extensions Prévus au Périmètre
- **Détection des contradictions internes :** Identifier automatiquement les incohérences fréquentes dans les CPS (ex: divergence de délai d'exécution entre le RC et le CPS).
- **Mise en cache intelligente :** Cache Redis indexé sur le hash SHA-256 des documents et des requêtes OCR/LLM pour des temps de réponse instantanés lors des réévaluations.

---

## 5. Matrice des Responsabilités Agentiques

Le système rompt définitivement avec le paradigme du « prompt magique unique ». Chaque agent dispose d'un contrat de données strict (validé par schéma Zod) et d'une mission univoque :

```text
               ┌───────────────────────┐
               │    Document Upload    │
               │ (PDF natif ou scanné) │
               └──────────┬────────────┘
                          │
                          ▼
            ┌────────────────────────────┐
            │   PDF & OCR Processor      │ ──► Extraction page par page
            │ (PaddleOCR + Tesseract.js) │      & détection illisibilité
            └─────────────┬──────────────┘
                          │ TenderPage[]
                          ▼
            ┌────────────────────────────┐
            │      Extractor Agent       │ ──► Identification des exigences
            │        (GPT-4.1)           │      & traçabilité à la page
            └─────────────┬──────────────┘
                          │ Requirement[]
                          ▼
            ┌────────────────────────────┐
            │      Qualifier Agent       │ ──► Confrontation déterministe
            │        (GPT-5.5)           │      + RAG sémantique (pgvector)
            └─────────────┬──────────────┘
                          │
               ┌──────────┴──────────┐
          [No-Go]                 [Go / Review]
               │                         │
               ▼                         ▼
      Arrêt argumenté          ┌────────────────────────────┐
      & Liste des Bloqueurs    │        Writer Agent        │ ──► Rédaction par section
                               │         (GPT-4.1)          │      ancrée sur preuves
                               └─────────────┬──────────────┘
                                             │ ProposalSection[]
                                             ▼
                               ┌────────────────────────────┐
                               │   Revue Humaine Étape 1    │ ◄── Validation / Retouche
                               └─────────────┬──────────────┘      par le rédacteur
                                             │ Sections approuvées
                                             ▼
                               ┌────────────────────────────┐
                               │      Compliance Agent      │ ──► Audit conformité, pièces
                               │         (GPT-5.5)          │      & contrôle anti-hallucination
                               └─────────────┬──────────────┘
                                             │
                                    ┌────────┴────────┐
                             [Anomalies]          [Conforme]
                                    │                 │
                                    ▼                 ▼
                              Révision Writer  ┌──────────────┐
                              ou Arbitrage     │ Export DOCX  │
                                   Humain      │   ou PDF     │
                                               └──────────────┘
```

| Agent | Rôle Métier | Entrées (Inputs) | Sorties (Outputs) |
| :--- | :--- | :--- | :--- |
| **PDF/OCR Processor** | Découpe le PDF, applique l'OCR si nécessaire, isole le texte page par page. | Fichier PDF source | `TenderPage[]` (avec pageNumber, statut, warnings OCR) |
| **Extractor Agent** | Analyse le texte, isole les exigences et identifie leur sévérité. | `TenderPage[]` | `Requirement[]` (avec sourcePage, extrait exact, catégorie, sévérité) |
| **Qualifier Agent** | Croise les exigences avec le profil d'entreprise (données chiffrées + vecteurs). | `Requirement[]` + Profil Entreprise + `pgvector` | `Qualification` (Go / No-Go / Review) + `EvidenceMatch[]` + Bloqueurs |
| **Writer Agent** | Rédige le projet de mémoire technique section par section à partir des preuves. | `Qualification` + Exigences + Preuves approuvées + Offres passées | `ProposalSection[]` (brouillon structuré à 80%) |
| **Compliance Agent** | Audite le mémoire contre la checklist du CPS et vérifie l'absence d'invention. | `ProposalSection[]` + Exigences + Pièces administratives | `ComplianceFinding[]` (statut conforme, corrections, escalades) |
| **Orchestrator** | Pilote l'état global, gère les reprises sur erreur et sollicite l'humain au bon moment. | État global du graphe | Transitions d'états, checkpoints persistés dans PostgreSQL |

---

## 6. Conclusion et Alignement avec les Critères d'Évaluation

Ce cadrage métier garantit à TenderPilot un alignement rigoureux avec les 5 critères de la grille officielle d'évaluation du hackathon :

1. **Profondeur Agentique (30%) :** Une chaîne de responsabilités claire où chaque agent a un contrat Zod explicite, avec mémoire d'état, relances conditionnelles et boucle de révision active.
2. **Produit Fonctionnel sur Cas Inconnus (25%) :** Une architecture capable d'avaler aussi bien des appels d'offres numériques que des scans intégraux sans faillir le jour de la démo.
3. **Fiabilité et Garde-fous (20%) :** L'accent absolu sur la traçabilité (1 clic vers la source originale), l'aveu d'ignorance face à l'inconnu, et l'intégration continue de l'humain dans la boucle.
4. **Qualité Technique (15%) :** Monorepo propre, typé, testé, documenté, opérable en une commande Docker Compose sans dépendance obscure.
5. **Pitch et Valeur Métier (10%) :** Une réponse concrète, mesurable et rentable à un problème économique critique pour les PME marocaines : **passer de 5 jours de doute à 5 minutes pour décider et une heure pour finaliser.**

---

## Sources institutionnelles

[^1]: Ministère de l'Économie et des Finances, [réforme des marchés publics — décret n° 2-22-431 du 8 mars 2023](https://www.finances.gov.ma/fr/Pages/detail-actualite.aspx?fiche=7497).
[^2]: Trésorerie Générale du Royaume, [rapport d'activité 2020](https://www.tgr.gov.ma/wps/wcm/connect/6a1be314-4752-4792-a3ec-8f3f180f874c/Rapport%2BTGR%2B2020-publi%C3%A9.pdf?CACHEID=6a1be314-4752-4792-a3ec-8f3f180f874c&MOD=AJPERES), passages consacrés à l'accès des TPME à la commande publique et à la dématérialisation.
