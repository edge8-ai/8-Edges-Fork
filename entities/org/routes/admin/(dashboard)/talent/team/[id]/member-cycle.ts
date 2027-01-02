import { teamMemberContractDates, teamMemberProbations } from "@/kernel/data/team-members";

/**
 * Where a member is in the employee cycle: the stage, when the probation ends
 * and when the contract began. A failed read raises. The page used to show
 * these blank, and a blank contract start is one HR would fill in again.
 */
export async function memberCycle(teamMemberId: string) {
  const [probations, contracts] = await Promise.all([teamMemberProbations([teamMemberId]), teamMemberContractDates([teamMemberId])]);
  const probation = probations.get(teamMemberId);
  const contract = contracts.get(teamMemberId);
  return probation && contract ? { ...probation, ...contract } : null;
}
