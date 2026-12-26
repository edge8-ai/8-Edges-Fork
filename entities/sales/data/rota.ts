import { whoIsOut } from "@/entities/time-off";
import { mustRows } from "@/kernel/data/read";
import { peopleHolding } from "@/kernel/identity/people-holding";
import { peopleOnRecord } from "@/kernel/identity/team-people";
import type { KindKey } from "../lib/profile";
import { lastTurn, routeEnquiry, type Rotas } from "../lib/rules/route-enquiry";
import { mustWrite, salesDb } from "./db";
import type { Opportunity } from "./opportunities";
import type { SalesPipeline } from "./pipeline";

// Who gets new opportunities. The rota names people for each kind; one of them
// may be chosen to take every new one of it. Someone counts only while they are
// on the team and still hold sales.work, so taking the permission away takes
// them out of the turn order too, with nothing to tidy up.

export type SalesPerson = { id: string; name: string };
/** Each kind's people, by name, and the one chosen to take every new one of it. */
export type OnRota = Record<KindKey, { people: SalesPerson[]; chosen: string | null }>;

export async function onRota(pipeline: SalesPipeline): Promise<OnRota> {
  const [res, holders] = await Promise.all([
    salesDb.from("sales_rota").select("kind, person_id, takes_all").eq("profile_id", pipeline.profileId).order("kind").order("person_id"),
    peopleHolding("sales.work"),
  ]);
  const rows = mustRows(res, "[sales] the rota") as unknown as { kind: string; person_id: string; takes_all: boolean }[];
  const names = await peopleOnRecord(rows.map((r) => r.person_id));
  const mayWork = new Set(holders);
  const rota: OnRota = Object.fromEntries(pipeline.profile.kinds.map((k) => [k.key, { people: [], chosen: null }]));
  for (const row of rows) {
    const person = names.get(row.person_id);
    if (!rota[row.kind] || !person || person.archived || !mayWork.has(row.person_id)) continue;
    rota[row.kind].people.push({ id: row.person_id, name: person.name });
    if (row.takes_all) rota[row.kind].chosen = row.person_id;
  }
  for (const { people } of Object.values(rota)) people.sort((a, b) => a.name.localeCompare(b.name));
  return rota;
}

/** The turn orders: who is on each, and who had the last turn, read from the opportunities there are. */
export function turnOrders(rota: OnRota, newestFirst: readonly Opportunity[]): Rotas {
  const turns = newestFirst.map((o) => ({ id: o.dealId, kind: o.kind, subjectId: o.subjectId, ownerId: o.ownerId, createdAt: o.createdAt, closedAt: o.closedAt }));
  const askedFor = new Map(newestFirst.flatMap((o) => (o.details.asked_for_person_id ? [[o.dealId, o.details.asked_for_person_id] as const] : [])));
  return Object.fromEntries(
    Object.entries(rota).map(([kind, { people }]) => {
      const ids = people.map((p) => p.id);
      return [kind, { people: ids, last: lastTurn(kind, ids, turns, askedFor) }];
    }),
  );
}

/** Who is on leave today. When leave cannot be read, a new opportunity still goes to somebody. */
export async function awayToday(today: string): Promise<string[]> {
  const out = await whoIsOut(today);
  if (out === null) console.error("[sales] leave could not be read; giving out new opportunities as if nobody is away");
  return (out ?? []).map((o) => o.personId);
}

/** For the form: who the next one of each kind goes to, and who is in to be asked for. */
export async function nextInTurn(pipeline: SalesPipeline, newestFirst: readonly Opportunity[], today: string): Promise<Record<KindKey, { next: string | null; people: SalesPerson[] }>> {
  const [rota, away] = await Promise.all([onRota(pipeline), awayToday(today)]);
  const orders = turnOrders(rota, newestFirst);
  return Object.fromEntries(
    Object.entries(rota).map(([kind, { people, chosen }]) => {
      const next = routeEnquiry(kind, orders, away, chosen);
      return [kind, { next: people.find((p) => p.id === next)?.name ?? null, people: people.filter((p) => !away.includes(p.id)) }];
    }),
  );
}

/** Saves a kind's rota: these people, and the one of them who takes every new one, if any. */
export async function saveRota(pipeline: SalesPipeline, kind: KindKey, personIds: readonly string[], chosen: string | null): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!pipeline.profile.kinds.some((k) => k.key === kind)) return { ok: false, error: "Pick a kind." };
  const ids = [...new Set(personIds)];
  if (chosen !== null && !ids.includes(chosen)) return { ok: false, error: "Whoever takes every new one is on the rota too." };
  const mayWork = new Set(await peopleHolding("sales.work"));
  if (ids.some((id) => !mayWork.has(id))) return { ok: false, error: "Someone on the list cannot work in Sales. Give them the role first." };

  const mine = () => salesDb.from("sales_rota");
  // Only one person of a kind may take every new one, so the last one is stood down before another is named.
  mustWrite(await mine().update({ takes_all: false }).eq("profile_id", pipeline.profileId).eq("kind", kind).eq("takes_all", true), "the rota");
  if (ids.length > 0) {
    const rows = ids.map((id) => ({ profile_id: pipeline.profileId, kind, person_id: id, takes_all: id === chosen }));
    mustWrite(await mine().upsert(rows, { onConflict: "profile_id,kind,person_id" }), "the rota");
  }
  const others = mine().delete().eq("profile_id", pipeline.profileId).eq("kind", kind);
  mustWrite(await (ids.length > 0 ? others.not("person_id", "in", `(${ids.join(",")})`) : others), "the rota");
  return { ok: true };
}
