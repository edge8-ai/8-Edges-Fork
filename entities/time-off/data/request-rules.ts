// Server-only. What a leave policy says about a request made under it: its name,
// whether it approves its own requests, and the types it lists for itself. The
// policy is reached by the id on the member's record, so the join is made here.
import { companyOs } from "@/kernel/data/supabase";
import { mustRows } from "@/kernel/data/read";
import { teamMemberLeavePolicies } from "@/kernel/data/team-members";

export type RequestRules = { id: string; name: string | null; auto_approve: boolean; leave_types: unknown };

/** The rules of these policies, by policy id. Raises when they cannot be read. */
export async function requestRulesOf(policyIds: (string | null)[]): Promise<Map<string, RequestRules>> {
  const ids = [...new Set(policyIds.filter((id): id is string => !!id))];
  if (ids.length === 0) return new Map();
  const rows = mustRows(await companyOs.from("leave_policies").select("id, name, auto_approve, leave_types").in("id", ids), "[time-off] request rules");
  return new Map(rows.map((row) => [row.id, row]));
}

/** The rules of the policy a member is on; null for a member with none. Raises when either read fails. */
export async function memberRequestRules(teamMemberId: string): Promise<RequestRules | null> {
  const policyId = (await teamMemberLeavePolicies([teamMemberId])).get(teamMemberId)?.leave_policy_id;
  return policyId ? (await requestRulesOf([policyId])).get(policyId) ?? null : null;
}
