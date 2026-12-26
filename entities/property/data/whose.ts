import { mustRows } from "@/kernel/data/read";
import { companyOs } from "@/kernel/data/supabase";
import { listOwnerOf, readMembers, type Member } from "./lists";

// Whose list a page shows and an action acts on: always the viewer's own, found from who they are and
// never from the request, so nothing can be asked for by name. A leader reads teams and the whole, not
// a person's list. One rule for both, so a button never reaches a list its page would not show.

export type Whose =
  | { status: "ok"; owner: { memberId: string; name: string | null } }
  /** `none`: no login is theirs. `ambiguous`: more than one could be. `shared`: an account with no list. `absent`: the login it counts as is no longer there. */
  | { status: "none" | "ambiguous" | "shared" | "absent" };

const plain = (email: string | null | undefined) => email?.trim().toLowerCase() || null;

/** The logins that are this person's: the ones linked to them, or, before the next sync links it, the one with their email. */
async function loginsOf(personId: string, members: readonly Member[]): Promise<Member[]> {
  const linked = members.filter((m) => m.person_id === personId);
  if (linked.length > 0) return linked;
  const [person] = mustRows(await companyOs.from("people").select("email").eq("id", personId).limit(1), "[property] the viewer's email") as { email: string | null }[];
  const email = plain(person?.email);
  return email ? members.filter((m) => m.person_id === null && plain(m.email) === email) : [];
}

/** The viewer's own list. `personId` is who the access is for (requirePermission's), so an admin viewing the Team pages as someone sees theirs. */
export async function ownList(personId: string | null): Promise<Whose> {
  if (!personId) return { status: "none" };
  const members = await readMembers();
  const mine = await loginsOf(personId, members);
  if (mine.length === 0) return { status: "none" };
  if (mine.length > 1) return { status: "ambiguous" };
  const list = await listOwnerOf(mine[0].id);
  if (list.kind === "shared") return { status: "shared" };
  const owner = members.find((m) => m.id === list.memberId);
  return owner ? { status: "ok", owner: { memberId: owner.id, name: owner.name } } : { status: "absent" };
}
