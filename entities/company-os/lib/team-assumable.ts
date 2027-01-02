// Who a Super Admin may view the Team pages as, and the session they have
// open, for Settings → Assume (docs/plans/2026-10-10-contractor-portal.md,
// PR 2). Contractors come first: checking what a contractor sees is the job
// this was built for. A failed read raises, so the list never quietly omits
// someone.
import { companyOs } from "@/kernel/data/supabase";
import { peopleNamesWithEmail, peopleSignIns } from "@/kernel/data/people";
import { mustRows } from "@/kernel/data/read";
import { teamMemberEmploymentTypes } from "@/kernel/data/team-members";
import { listTeamMemberPeople } from "@/kernel/data/team-members-lists";
import { NAME_COLUMNS, type NamedPerson, personName } from "@/kernel/config/people-name";
import { EMPLOYMENT_TYPE_LABEL, type EmploymentType } from "@/kernel/identity/employment-types";
import { PORTAL_STATUSES } from "@/kernel/identity/team-statuses";

export type AssumableTeamMember = { personId: string; name: string; kind: string; contractor: boolean };

export async function listAssumableTeamMembers(): Promise<AssumableTeamMember[]> {
  const members = await listTeamMemberPeople({ statuses: PORTAL_STATUSES, employment: "any" });
  const personIds = members.map((m) => m.person_id);
  const [types, names, signIns] = await Promise.all([
    teamMemberEmploymentTypes(members.map((m) => m.id)),
    peopleNamesWithEmail(personIds),
    peopleSignIns(personIds),
  ]);
  const seen = new Set<string>();
  const out: AssumableTeamMember[] = [];
  for (const { id, person_id: personId } of members) {
    // Only someone with a login has a Team view to look at.
    if (!signIns.get(personId)?.auth_user_id || seen.has(personId)) continue;
    seen.add(personId);
    const type = types.get(id)?.employment_type;
    out.push({
      personId,
      name: personName(names.get(personId), "Team member"),
      kind: EMPLOYMENT_TYPE_LABEL[type as EmploymentType] ?? "Team member",
      contractor: type === "contract",
    });
  }
  return out.sort((a, b) => Number(b.contractor) - Number(a.contractor) || a.name.localeCompare(b.name));
}

/** The open team session this admin started, if any: whom they are viewing and until when. */
export async function openTeamAssume(adminEmail: string): Promise<{ name: string; expiresAt: string } | null> {
  const rows = mustRows(
    await companyOs
      .from("portal_assume_sessions")
      .select(`expires_at, people!portal_assume_sessions_person_id_fkey(${NAME_COLUMNS})`)
      .eq("surface", "team")
      .eq("started_by", adminEmail)
      .is("ended_at", null)
      .gt("expires_at", new Date().toISOString())
      .order("started_at", { ascending: false })
      .limit(1),
    "[team/assumable] portal_assume_sessions",
  ) as unknown as { expires_at: string; people: NamedPerson | null }[];
  const open = rows[0];
  return open ? { name: personName(open.people, "Team member"), expiresAt: open.expires_at } : null;
}
