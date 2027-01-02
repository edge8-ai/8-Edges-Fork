import type { MemberIO, WithEmail } from "@/entities/property/lib/member-links";
import { listPeopleFlaggedTeamWithEmail } from "@/kernel/data/people-lists";
import { mustPages } from "@/kernel/data/read";
import { mustWrite, propertyDb } from "./db";

/** The database's side of linking members to people. It writes person_id and nothing else, and only where it is still empty. */
export const memberIO: MemberIO = {
  unlinked: () =>
    mustPages<WithEmail>("[property] members with no person", (from, to) =>
      propertyDb.from("property_members").select("id, email").eq("is_present", true).is("person_id", null).order("id").range(from, to),
    ),
  // Matched by address alone, so the names the read also carries stop here.
  team: async () => (await listPeopleFlaggedTeamWithEmail()).map(({ id, email }) => ({ id, email })),
  async linkedPeople() {
    const rows = await mustPages<{ person_id: string }>("[property] members with a person", (from, to) =>
      propertyDb.from("property_members").select("person_id").not("person_id", "is", null).order("id").range(from, to),
    );
    return new Set(rows.map((r) => r.person_id));
  },
  async link(memberId, personId) {
    // A member linked since the read matches nothing, and the returned rows say so.
    const res = await propertyDb.from("property_members").update({ person_id: personId }).eq("id", memberId).is("person_id", null).select("id");
    mustWrite(res, "a member's person");
    return (res.data ?? []).length > 0;
  },
};
