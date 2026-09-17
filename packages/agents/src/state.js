/**
 * @typedef {Object} OrchestratorState
 * @property {string} tenderId
 * @property {import("@tenderpilot/contracts").Tender | null} tender
 * @property {Array<import("@tenderpilot/contracts").TenderPage>} pages
 * @property {Array<import("@tenderpilot/contracts").Requirement>} requirements
 * @property {import("@tenderpilot/contracts").CompanyProfile | null} companyProfile
 * @property {Array<import("@tenderpilot/contracts").EvidenceMatch>} evidenceMatches
 * @property {import("@tenderpilot/contracts").Qualification | null} qualification
 * @property {import("@tenderpilot/contracts").Proposal | null} proposal
 * @property {Array<import("@tenderpilot/contracts").ComplianceFinding>} complianceFindings
 * @property {Array<string>} errors
 */

/**
 * Creates an empty initial state for an orchestrator run.
 * @param {string} tenderId
 * @returns {OrchestratorState}
 */
export function createInitialState(tenderId) {
  return {
    tenderId,
    tender: null,
    pages: [],
    requirements: [],
    companyProfile: null,
    evidenceMatches: [],
    qualification: null,
    proposal: null,
    complianceFindings: [],
    errors: [],
  };
}
