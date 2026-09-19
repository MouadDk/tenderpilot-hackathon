/**
 * Turns any failure into a message a non-technical user can act on, and says
 * whether retrying can help. Permanent failures (a broken document, a refused
 * key) are not retried: the same input would fail the same way.
 */

/** An error whose message is already written for the user. */
export function userFailure(message, { permanent = true } = {}) {
  return Object.assign(new Error(message), { userMessage: message, permanent });
}

function detail(error) {
  return String(error?.message ?? error).replace(/\s+/g, " ").trim().slice(0, 120);
}

export function describeFailure(error) {
  if (error?.userMessage) return { message: error.userMessage, permanent: Boolean(error.permanent) };

  const name = String(error?.name ?? error?.constructor?.name ?? "");
  const message = String(error?.message ?? error ?? "");
  const status = Number(error?.status ?? error?.statusCode ?? 0);
  const code = String(error?.code ?? error?.cause?.code ?? "");

  if (name === "PasswordException" || /No password given|Incorrect Password/i.test(message)) {
    return {
      permanent: true,
      message: "Le PDF est protégé par un mot de passe. Enregistrez-le sans protection, puis téléversez-le à nouveau.",
    };
  }
  if (name === "InvalidPDFException" || /Invalid PDF structure|Invalid XRef|bad XRef|PDF header|Unexpected end of/i.test(message)) {
    return {
      permanent: true,
      message: "Le fichier est endommagé ou n'est pas un PDF valide (structure illisible). Exportez-le à nouveau en PDF, puis téléversez-le.",
    };
  }
  if (name === "LengthFinishReasonError" || /length limit was reached/i.test(message)) {
    // Retried once: a second reasoning pass is often shorter.
    return {
      permanent: false,
      message: "La réponse du modèle a dépassé la limite de longueur fixée pour maîtriser la consommation. L'étape est relancée automatiquement.",
    };
  }
  const missingConfig = message.match(/Missing required AI configuration: (\w+)/);
  if (missingConfig) {
    return {
      permanent: true,
      message: `Configuration du service d'IA incomplète : la variable ${missingConfig[1]} est vide dans le fichier .env.`,
    };
  }
  if (status === 401 || status === 403) {
    return {
      permanent: true,
      message: `La clé du service d'IA est refusée (HTTP ${status}). Vérifiez les clés dans le fichier .env.`,
    };
  }
  if (status === 429) {
    return {
      permanent: false,
      message: "Le service d'IA limite temporairement les appels (quota ou débit). Réessayez dans quelques minutes.",
    };
  }
  if (status >= 500
    || /APIConnection|Timeout/i.test(name)
    || /ECONNREFUSED|ENOTFOUND|ECONNRESET|ETIMEDOUT|EAI_AGAIN/.test(code)
    || /Connection error|fetch failed|timed out|socket hang up/i.test(message)) {
    return {
      permanent: false,
      message: `Le service d'IA est injoignable pour le moment (${detail(error)}). Les étapes terminées sont conservées : réessayez dans quelques minutes.`,
    };
  }
  return { permanent: false, message: detail(error) || "Erreur inconnue." };
}
