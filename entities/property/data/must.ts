import { mustPages, mustPagesIn, mustRows } from "@/kernel/data/read";
import { MUST_COLUMNS, keepOnly, noMustDos, splitMustDos, toMustDo, type MustDo, type MustDoRow, type MustDos, type MustScope } from "../lib/must";
import { isStaleArrears } from "../lib/stale";
import { propertyDb } from "./db";

// Must do's reads. A rule in shadow is one the agency is still trying out: it is read only for
// someone who may see it (includeShadow), never for the person whose work it would be. Every read
// raises on failure, so a failed read never shows as nothing to do.
//
// A tenant far behind with no arrears task is a record to correct, not a notice to send, so every
// read here leaves it out and data/stale.ts lists it instead.

const kept = (rows: MustDoRow[]): MustDo[] => rows.filter((r) => !isStaleArrears(r)).map(toMustDo);

/**
 * Must dos for a set of owners (one person's, or a pod's). Someone who covers for the managers
 * (`backstop`) also gets every one old enough to be theirs to chase, whoever owns it.
 */
export async function readMustDos(opts: { ownerIds: readonly string[]; backstop: boolean; includeShadow: boolean }): Promise<MustDos> {
  const read = () => {
    const q = propertyDb.from("property_must_do").select(MUST_COLUMNS);
    return opts.includeShadow ? q : q.eq("rule_status", "live");
  };
  const [own, covered] = await Promise.all([
    mustPagesIn<MustDoRow>(opts.ownerIds, "[property] must dos", (slice, from, to) =>
      read().in("owner_member_id", slice).order("must_id").range(from, to),
    ),
    opts.backstop ? mustPages<MustDoRow>("[property] the must dos to cover", (from, to) => read().eq("for_backstop", true).order("must_id").range(from, to)) : [],
  ]);
  const seen = new Set(own.map((r) => r.must_id));
  return splitMustDos(kept([...own, ...covered.filter((r) => !seen.has(r.must_id))]));
}

/** The must dos nobody owns, for whoever leads: properties the property system gives no manager. */
export async function readNoOwnerMustDos(): Promise<MustDos> {
  const rows = await mustPages<MustDoRow>("[property] must dos with no owner", (from, to) =>
    propertyDb.from("property_must_do").select(MUST_COLUMNS).is("owner_member_id", null).order("must_id").range(from, to),
  );
  return splitMustDos(kept(rows));
}

/** Every must do, tried-out rules and every state included: what the Workboard cards are kept in step with. */
export async function readEveryMustDo(): Promise<MustDo[]> {
  return kept(
    await mustPages<MustDoRow>("[property] every must do", (from, to) => propertyDb.from("property_must_do").select(MUST_COLUMNS).order("must_id").order("stage").range(from, to)),
  );
}

/**
 * One must do at one stage, in any state, or null once it is gone. The stage is asked for too: an
 * arrears round keeps its id from the first notice to court, so the id alone would say a notice that
 * was sent is still to send.
 */
export async function readMustDoAt(id: string, stage: number): Promise<MustDo | null> {
  const rows = mustRows(await propertyDb.from("property_must_do").select(MUST_COLUMNS).eq("must_id", id).eq("stage", stage).limit(1), "[property] one must do") as MustDoRow[];
  return kept(rows)[0] ?? null;
}

/** Everyone who shares a pod with this person, themselves first; just them when they are in none. */
function podPeople(memberId: string, rows: readonly { pod: string; member_id: string }[]): string[] {
  const pods = new Set(rows.filter((r) => r.member_id === memberId).map((r) => r.pod));
  return [...new Set([memberId, ...rows.filter((r) => pods.has(r.pod)).map((r) => r.member_id)])];
}

/** Every pod and its people: a few dozen rows, read whole. */
export async function readPods(): Promise<{ pod: string; member_id: string }[]> {
  return mustRows(await propertyDb.from("property_pods").select("pod, member_id").order("pod").order("member_id"), "[property] the pods") as { pod: string; member_id: string }[];
}

/** Whether this login is in one of the groups that cover for the managers. */
async function coversForManagers(memberId: string): Promise<boolean> {
  const [member, groups] = await Promise.all([
    propertyDb.from("property_members").select("groups").eq("id", memberId).limit(1).then((r) => mustRows(r, "[property] a login's groups") as { groups: string[] | null }[]),
    propertyDb.from("property_groups").select("name").eq("is_backstop", true).then((r) => mustRows(r, "[property] the groups that cover") as { name: string }[]),
  ]);
  const mine = new Set(member[0]?.groups ?? []);
  return groups.some((g) => mine.has(g.name));
}

/** The Mine and My pod switch, for someone whose pod has someone else in it: the scope shown, and how many are due in each. */
export type PodSwitch = { scope: MustScope; mineDue: number; podDue: number };

export type PersonMustDos = {
  must: MustDos;
  /** Whether Must do is on this page at all. */
  shown: boolean;
  podSwitch: PodSwitch | null;
  /** They cover for the managers, so they see the old ones too. */
  backstop: boolean;
  /** Whose must dos `must` holds: the person, or their pod. None while Must do is off. */
  owners: string[];
  /** The rules live now. */
  liveRules: string[];
};

/**
 * A person's Must do, and whether it is on their page at all. It is shown when a rule is visible to
 * the viewer, even with nothing due, so an empty list reads as nothing to do and never as a page
 * without one.
 *
 * Mine is the person's own (and what they cover for); My pod adds everyone's in their pods. Both
 * come from one read of the pod, so the switch can count each. Under My pod every must do names
 * whose property it is; under Mine only someone else's does. The property's manager still owns it.
 */
export async function readPersonMustDos(memberId: string, opts: { includeShadow: boolean; scope?: MustScope }): Promise<PersonMustDos> {
  const [rules, backstop, pods] = await Promise.all([
    propertyDb
      .from("property_rules")
      .select("rule_key, status")
      .in("status", ["shadow", "live"])
      .then((r) => mustRows(r, "[property] the rules a viewer may see") as { rule_key: string; status: "shadow" | "live" }[]),
    coversForManagers(memberId),
    readPods(),
  ]);
  const liveRules = rules.flatMap((r) => (r.status === "live" ? [r.rule_key] : []));
  // A bond still open is counted, never a must do, so its rule alone does not put the list on the page.
  const shown = rules.some((r) => r.rule_key !== "bond_open" && (opts.includeShadow || r.status === "live"));
  if (!shown) return { must: noMustDos(), shown, podSwitch: null, backstop, owners: [], liveRules };

  const people = podPeople(memberId, pods);
  const all = await readMustDos({ ownerIds: people, backstop, includeShadow: opts.includeShadow });
  const mine = keepOnly(all, (m) => m.ownerId === memberId || (backstop && m.forBackstop));
  const podSwitch: PodSwitch | null = people.length > 1 ? { scope: opts.scope ?? "mine", mineDue: mine.due.length, podDue: all.due.length } : null;
  const podView = podSwitch?.scope === "pod";
  const must = podView ? all : mine;

  const isNamed = (m: MustDo) => m.ownerId !== null && (podView || m.ownerId !== memberId);
  const names = await namesOf([...must.due, ...must.paused, ...must.soon].filter(isNamed).flatMap((m) => m.ownerId ?? []));
  const named = (m: MustDo): MustDo => (isNamed(m) ? { ...m, ownerName: names.get(m.ownerId as string) ?? "Another manager" } : m);
  return {
    must: { ...must, due: must.due.map(named), paused: must.paused.map(named), soon: must.soon.map(named) },
    shown,
    podSwitch,
    backstop,
    owners: podView ? people : [memberId],
    liveRules,
  };
}

/** What each login is called, for the ones that have a name. No ids, no read. */
export async function namesOf(memberIds: readonly string[]): Promise<Map<string, string>> {
  const rows = await mustPagesIn<{ member_id: string; name: string | null }>([...new Set(memberIds)], "[property] logins' names", (slice, from, to) =>
    propertyDb.from("property_who").select("member_id, name").in("member_id", slice).order("member_id").range(from, to),
  );
  return new Map(rows.flatMap((r) => (r.name ? [[r.member_id, r.name] as const] : [])));
}
