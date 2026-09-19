const BLOCKING = new Set(["blocker", "error"]);

/**
 * The proposal can be validated only when every section is approved, a compliance
 * review ran after the last change, and no blocking finding is left open. Compliance
 * refuses validation otherwise, with the reasons shown to the user.
 */
export function evaluateApprovalGate({ sections = [], findings = [], run = null }) {
  const reasons = [];
  if (!sections.length) reasons.push("Aucun mémoire n'a encore été rédigé.");
  const pending = sections.filter((section) => section.status !== "approved").length;
  if (pending) reasons.push(`${pending} section(s) ne sont pas encore validées.`);
  if (!run || !["completed", "needs_review"].includes(run.status)) {
    reasons.push("La revue de conformité n'a pas encore été exécutée avec succès.");
  } else {
    const lastChange = sections.reduce((latest, section) => (section.updatedAt > latest ? section.updatedAt : latest), "");
    if (run.completedAt && lastChange > run.completedAt) {
      reasons.push("Le mémoire a changé depuis la dernière revue de conformité : relancez-la.");
    }
  }
  const openBlocking = findings.filter((item) => item.status === "open" && BLOCKING.has(item.severity)).length;
  if (openBlocking) reasons.push(`${openBlocking} point(s) de conformité bloquant(s) restent ouverts.`);
  return { canApprove: reasons.length === 0, reasons, openBlocking };
}
