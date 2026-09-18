import {
  getCompanyProfile,
  listCompanyDocuments,
  listReferenceProjects,
  listTeamMembers,
} from "@tenderpilot/database";

export function createCompanyService({ pool }) {
  return {
    getProfile() {
      return getCompanyProfile(pool);
    },
    getDocuments() {
      return listCompanyDocuments(pool);
    },
    getReferences() {
      return listReferenceProjects(pool);
    },
    getTeam() {
      return listTeamMembers(pool);
    },
    async getCompleteData() {
      const [profile, documents, references, team] = await Promise.all([
        getCompanyProfile(pool),
        listCompanyDocuments(pool),
        listReferenceProjects(pool),
        listTeamMembers(pool),
      ]);
      return {
        profile,
        documents,
        references,
        team,
      };
    },
  };
}
