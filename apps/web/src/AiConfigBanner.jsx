import React, { useEffect, useState } from "react";

/**
 * Warns from the first screen when the AI keys are missing from .env, instead of letting
 * the user discover it after uploading a tender. Only variable names are shown.
 */
export function AiConfigBanner() {
  const [missing, setMissing] = useState([]);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/health")
      .then((response) => response.json())
      .then((health) => {
        if (!cancelled && health.ai?.status === "missing") setMissing(health.ai.missing ?? []);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  if (!missing.length) return null;
  return (
    <div className="ai-config-banner" role="alert">
      <strong>Clés d'IA manquantes.</strong>{" "}
      Les agents ne peuvent pas analyser d'appel d'offres : renseignez {missing.join(", ")} dans le fichier
      <code>.env</code> (voir <code>.env.example</code>), puis relancez <code>docker compose up</code>.
    </div>
  );
}
