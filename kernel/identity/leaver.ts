// Whether a person has left the team (O1.159): a team record that is alumni or
// terminated, and none that still grants the Team view. The access resolver
// reads it for anyone with no live team record, and a leaver then holds only
// what an entity's forLeavers implier gives them (access-contributions.ts).
//
// The answer decides what someone may see, so a failed read throws (A.12):
// refusing a request is better than resolving a leaver as a stranger whose
// old grants still count.
import { companyOs } from "@/kernel/data/supabase";
import { mustRows } from "@/kernel/data/read";
import { perRender } from "@/kernel/identity/per-render";
import { LEAVER_STATUSES, PORTAL_STATUSES } from "@/kernel/identity/team-statuses";

/** True when every team record this person has is one of the leaver statuses, and there is at least one. */
export function isLeaverFrom(statuses: readonly string[]): boolean {
  if (statuses.length === 0) return false;
  if (statuses.some((s) => PORTAL_STATUSES.includes(s))) return false;
  return statuses.some((s) => (LEAVER_STATUSES as readonly string[]).includes(s));
}

/** Whether this person has left the team, read once per render. */
export const isLeaver = perRender(async (personId: string): Promise<boolean> => {
  const rows = mustRows(
    await companyOs.from("team_members").select("status").eq("person_id", personId),
    "[identity/leaver] team_members",
  );
  return isLeaverFrom(rows.map((r) => r.status as string));
});
