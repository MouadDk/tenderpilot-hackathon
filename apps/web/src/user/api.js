export async function requestJson(url, options = {}) {
  // A JSON content type without a body (DELETE) is refused by the API.
  const headers = options.body ? { "Content-Type": "application/json" } : {};
  const response = await fetch(url, { headers, ...options });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.message || result.error || `Erreur ${response.status}`);
  return result;
}

export const MAX_UPLOAD_MB = 50;

/** Uploads a PDF; returns the tender (an identical file already uploaded is reused). */
export async function uploadTender(file) {
  if (file.size > MAX_UPLOAD_MB * 1024 * 1024) {
    throw new Error(`Le fichier fait ${Math.round(file.size / 1024 / 1024)} Mo : la taille maximale est de ${MAX_UPLOAD_MB} Mo.`);
  }
  if (!file.size) throw new Error("Le fichier PDF est vide.");
  const body = new FormData();
  body.append("file", file);
  let response;
  try {
    response = await fetch("/api/tenders", { method: "POST", body });
  } catch {
    throw new Error("Le serveur est injoignable : vérifiez que l'application est démarrée, puis réessayez.");
  }
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(result.message || (response.status === 413
      ? `Le fichier dépasse la taille maximale de ${MAX_UPLOAD_MB} Mo.`
      : `Le téléversement a échoué (erreur ${response.status}).`));
  }
  return result.tender;
}
