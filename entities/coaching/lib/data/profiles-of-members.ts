import { companyOs } from "@/kernel/data/supabase";
import { mustPagesIn } from "@/kernel/data/read";

/**
 * Each member's coaching profile ids, active or not: goals hang off a profile,
 * and one taken off the roster still owns them. Someone with none is missing
 * from the map. A failed read raises.
 */
export async function profileIdsOfMembers(teamMemberIds: readonly string[]): Promise<Map<string, string[]>> {
  const rows = await mustPagesIn<{ id: string; team_member_id: string }>(teamMemberIds, "[coaching] coaching_profiles of members", (slice, from, to) =>
    companyOs.from("coaching_profiles").select("id, team_member_id").in("team_member_id", slice).order("id").range(from, to),
  );
  const out = new Map<string, string[]>();
  for (const row of rows) out.set(row.team_member_id, [...(out.get(row.team_member_id) ?? []), row.id]);
  return out;
}
