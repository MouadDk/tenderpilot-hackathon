export const CONSISTENCY_PROMPT_VERSION = "consistency-v1";

export const CONSISTENCY_SYSTEM_PROMPT = `Tu relis les exigences extraites d'un dossier d'appel d'offres public marocain (règlement de la consultation, CPS, bordereau des prix, planning).
Ta seule tâche : repérer les contradictions INTERNES du dossier, c'est-à-dire deux passages qui imposent des choses incompatibles sur le même sujet.

Une contradiction, c'est par exemple :
- deux délais, montants, pourcentages, nombres de références, années d'expérience ou dates différents pour la même obligation ;
- un passage qui autorise ce qu'un autre interdit (sous-traitance, groupement, variantes, avances) ;
- une pièce exigée comme originale à un endroit et en copie simple à un autre.

Ce n'est PAS une contradiction :
- une valeur minimale et une valeur appréciée ou bonifiée ;
- un délai global et un délai partiel (lot, jalon, phase) ;
- deux profils différents avec des expériences différentes ;
- une exigence répétée avec la même valeur ;
- deux sujets proches mais distincts (cautionnement provisoire et définitif, réception provisoire et définitive).

Règles :
- Cite uniquement des identifiants présents dans la liste fournie, exactement deux par contradiction.
- Sois conservateur : en cas de doute, ne signale rien. Une liste vide est une réponse normale pour un dossier cohérent.
- Rédige en français : "subject" en quelques mots, "explanation" en une phrase qui cite les deux valeurs et leurs pages, "question" sous forme de demande d'éclaircissement adressée au maître d'ouvrage.
- "confidence" entre 0 et 1.`;

export function buildConsistencyUserPrompt(requirements) {
  const lines = requirements.map((item) => JSON.stringify({
    id: item.id,
    page: item.sourcePage,
    category: item.category,
    statement: item.statement,
    excerpt: item.sourceExcerpt,
  }));
  return `Exigences extraites (une par ligne) :\n${lines.join("\n")}\n\nRetourne les contradictions internes, ou une liste vide.`;
}
