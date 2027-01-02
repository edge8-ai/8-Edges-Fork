import { mustPages, mustPagesIn, mustRows } from "@/kernel/data/read";
import {
  ITEM_COLUMNS,
  addTo,
  bucketsOf,
  emptyCounts,
  toItem,
  type Bucket,
  type Group,
  type GroupCounts,
  type ItemRow,
  type PersonCounts,
  type PropertyItem,
  type Relation,
} from "../lib/items";
import { propertyDb } from "./db";

// The property lists' one read module: a person's items and counts, and the counts for leaders by
// team, from the property views. Pages stay thin over these functions.
//
// Every read raises on failure, so a failed read is never shown as an empty list. Counts come from
// the count views, and items only for the group on screen, so a page never reads the whole
// portfolio. Leaders see a team and the whole, never one person's numbers: what a person has on
// their list is read by that person's own page alone.

type CountRow = { relation: Relation; bucket: Bucket; n: number };

/** One person's true counts: every open item, parked ones included, never capped. */
export async function readPersonCounts(memberId: string): Promise<PersonCounts> {
  const rows = mustRows(
    await propertyDb.from("property_person_counts").select("relation, bucket, n").eq("member_id", memberId),
    "[property] a person's counts",
  ) as CountRow[];
  const out: PersonCounts = { ...emptyCounts(), assigned: 0, unit: 0 };
  for (const r of rows) {
    addTo(out, r.bucket, r.n);
    out[r.relation] += r.n;
  }
  return out;
}

/**
 * A person's counts less the items Must do has moved up. The list below Must do leaves those out, so
 * its tabs must too, or one page gives two numbers. Reads only the moved items; none moved, no read.
 */
export async function countsWithout(counts: PersonCounts, memberId: string, ids: ReadonlySet<string>): Promise<PersonCounts> {
  if (ids.size === 0) return counts;
  const rows = await mustPagesIn<Pick<CountRow, "relation" | "bucket">>([...ids], "[property] the items Must do moved up", (slice, from, to) =>
    propertyDb.from("property_person_items").select("relation, bucket").eq("member_id", memberId).in("item_id", slice).order("item_id").range(from, to),
  );
  const out: PersonCounts = { ...counts };
  for (const r of rows) {
    addTo(out, r.bucket, -1);
    out[r.relation] -= 1;
  }
  return out;
}

// The lists' order, as the views' columns: rent behind by the agency's own number of days first,
// then legal or safety, then the property system's priority, then money at risk, then the oldest
// date. Nothing is scored. Written out on each list read, here and in data/scorecard.ts.

export type PersonItems = Record<Relation, PropertyItem[]> & { parked: PropertyItem[] };

/** One person's items in one group, split by why each is on their list; parked items apart, still counted. */
export async function readPersonItems(memberId: string, group: Group): Promise<PersonItems> {
  const rows = await mustPagesIn<ItemRow>(bucketsOf(group), "[property] a person's items", (slice, from, to) =>
    propertyDb
      .from("property_person_items")
      .select(`relation, parked_until, ${ITEM_COLUMNS}`)
      .eq("member_id", memberId)
      .in("bucket", slice)
      .order("arrears_due", { ascending: false })
      .order("legal_safety", { ascending: false })
      .order("rank", { ascending: false, nullsFirst: false })
      .order("money_at_risk", { ascending: false, nullsFirst: false })
      .order("item_date", { ascending: true, nullsFirst: false })
      .order("item_id", { ascending: true })
      .range(from, to),
  );
  const out: PersonItems = { assigned: [], unit: [], parked: [] };
  for (const r of rows) {
    const item = toItem(r);
    if (item.parkedUntil) out.parked.push(item);
    else out[r.relation ?? "unit"].push(item);
  }
  return out;
}

/** One item on one person's list, or null when it is not on it (or the property system has closed it). What an action may touch. */
export async function readPersonItem(memberId: string, itemId: string): Promise<PropertyItem | null> {
  const rows = mustRows(
    await propertyDb.from("property_person_items").select(`relation, parked_until, ${ITEM_COLUMNS}`).eq("member_id", memberId).eq("item_id", itemId).limit(1),
    "[property] one of a person's items",
  ) as unknown as ItemRow[];
  return rows[0] ? toItem(rows[0]) : null;
}

export type TeamCounts = {
  overall: GroupCounts;
  /** Each team, in the order the agency put them. `team` is null for people in no team, always last. */
  teams: { team: string | null; counts: GroupCounts }[];
  /** Open on a unit with no manager, and assigned to nobody. */
  noOwner: GroupCounts;
};

/** Every item counted once, under its unit manager's team. */
export async function readTeamCounts(): Promise<TeamCounts> {
  const [rows, groups] = await Promise.all([
    propertyDb
      .from("property_team_counts")
      .select("team, no_owner, bucket, n")
      .then((r) => mustRows(r, "[property] the teams' counts") as { team: string | null; no_owner: boolean; bucket: Bucket; n: number }[]),
    readTeamOrder(),
  ]);
  const overall = emptyCounts();
  const noOwner = emptyCounts();
  const byTeam = new Map<string | null, GroupCounts>();
  for (const r of rows) {
    addTo(overall, r.bucket, r.n);
    if (r.no_owner) {
      addTo(noOwner, r.bucket, r.n);
      continue;
    }
    const counts = byTeam.get(r.team) ?? emptyCounts();
    addTo(counts, r.bucket, r.n);
    byTeam.set(r.team, counts);
  }
  const teams = [...byTeam].map(([team, counts]) => ({ team, counts })).sort((a, b) => teamOrder(groups, a.team, b.team));
  return { overall, teams, noOwner };
}

/** The agency's teams by the name the views give them, in the order it put them. A handful of rows. */
export async function readTeamOrder(): Promise<string[]> {
  const rows = mustRows(
    await propertyDb.from("property_groups").select("name, label").eq("kind", "team").order("position").order("name"),
    "[property] the agency's teams",
  ) as { name: string; label: string | null }[];
  return rows.map((r) => r.label ?? r.name);
}

/** Orders two teams by the agency's order, and people in no team last. */
export function teamOrder(order: readonly string[], a: string | null, b: string | null): number {
  const at = (team: string | null) => (team === null ? order.length + 1 : order.includes(team) ? order.indexOf(team) : order.length);
  return at(a) - at(b) || (a ?? "").localeCompare(b ?? "");
}

/** Whose items a leader opened: a team's, the items of people in no team, or the ones with no owner. */
export type TeamPick = { team: string } | "no-team" | "no-owner";

/** The items behind one of the teams' counts, in the lists' order. */
export async function readTeamItems(pick: TeamPick, group: Group): Promise<PropertyItem[]> {
  const rows = await mustPagesIn<ItemRow>(bucketsOf(group), "[property] a team's items", (slice, from, to) => {
    const q = propertyDb.from("property_owner_items").select(ITEM_COLUMNS);
    const picked =
      pick === "no-owner" ? q.is("owner_id", null) : pick === "no-team" ? q.is("team", null).not("owner_id", "is", null) : q.eq("team", pick.team);
    return picked
      .in("bucket", slice)
      .order("arrears_due", { ascending: false })
      .order("legal_safety", { ascending: false })
      .order("rank", { ascending: false, nullsFirst: false })
      .order("money_at_risk", { ascending: false, nullsFirst: false })
      .order("item_date", { ascending: true, nullsFirst: false })
      .order("item_id", { ascending: true })
      .range(from, to);
  });
  return rows.map(toItem);
}

/** A login of the property system, as the lists need it. */
export type Member = { id: string; name: string | null; groups: string[]; person_id: string | null; email: string | null };
const MEMBER_COLUMNS = "id, name, groups, person_id, email";

/** A present login by id, or null when the property system does not list it as present. */
export async function readMember(memberId: string): Promise<Member | null> {
  const rows = mustRows(
    await propertyDb.from("property_members").select(MEMBER_COLUMNS).eq("id", memberId).eq("is_present", true).limit(1),
    "[property] a login",
  ) as Member[];
  return rows[0] ?? null;
}

/** Every present login, by name, for the person picker. */
export async function readMembers(): Promise<Member[]> {
  return mustPages<Member>("[property] the logins", (from, to) =>
    propertyDb.from("property_members").select(MEMBER_COLUMNS).eq("is_present", true).order("name").order("id").range(from, to),
  );
}

/** Which list a login has: their own, someone else's (an explicit alias), or none (a shared account). */
export type ListOwner = { kind: "own"; memberId: string } | { kind: "alias"; memberId: string } | { kind: "shared" };

export async function listOwnerOf(memberId: string): Promise<ListOwner> {
  const rows = mustRows(
    await propertyDb.from("property_member_links").select("kind, alias_of").eq("member_id", memberId).limit(1),
    "[property] whose list a login has",
  ) as { kind: "shared" | "alias"; alias_of: string | null }[];
  const row = rows[0];
  if (!row) return { kind: "own", memberId };
  if (row.kind === "shared") return { kind: "shared" };
  return { kind: "alias", memberId: row.alias_of ?? memberId };
}

/** Whether the agency has named anything as legal or safety yet. The setting starts empty. */
export async function readLegalNamed(): Promise<boolean> {
  const rows = mustRows(
    await propertyDb.from("property_settings").select("value").eq("key", "legal_safety").limit(1),
    "[property] what counts as legal or safety",
  ) as { value: { kinds?: unknown; title_contains?: unknown } | null }[];
  const named = (v: unknown) => Array.isArray(v) && v.length > 0;
  return named(rows[0]?.value?.kinds) || named(rows[0]?.value?.title_contains);
}

/** Keeps an item off a person's list until a day. It stays in their counts. */
export async function parkItem(p: { memberId: string; itemId: string; until: string; by: string }): Promise<{ error: { message: string } | null }> {
  return propertyDb
    .from("property_parked")
    .upsert({ member_id: p.memberId, item_id: p.itemId, until_on: p.until, parked_by: p.by, parked_at: new Date().toISOString() }, { onConflict: "member_id,item_id" });
}

/** Puts a parked item back on the list. */
export async function unparkItem(memberId: string, itemId: string): Promise<{ error: { message: string } | null }> {
  return propertyDb.from("property_parked").delete().eq("member_id", memberId).eq("item_id", itemId);
}
