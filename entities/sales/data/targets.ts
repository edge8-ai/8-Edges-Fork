import { mustRows } from "@/kernel/data/read";
import type { KindKey, StageKey } from "../lib/profile";
import { mustWrite, salesDb } from "./db";
import type { SalesPipeline } from "./pipeline";

// What the team aims for in a month: how many won, and how many reaching each
// stage the profile counts, for each kind. A target is a kind's, never a
// person's.

/** "won", or the key of a stage the profile counts. */
export type Measure = "won" | StageKey;
export type KindTargets = Record<Measure, number | null>;
export type TargetEntry = { kind: KindKey; measure: Measure; figure: number | null };

const measuresOf = ({ profile }: SalesPipeline): Measure[] => ["won", ...profile.countedStages];
const firstDay = (month: string) => `${month}-01`;

/** A month's targets ("2026-11"), of every kind; null where none is set. */
export async function targetsFor(pipeline: SalesPipeline, month: string): Promise<Record<KindKey, KindTargets>> {
  const rows = mustRows(await salesDb.from("sales_targets").select("kind, measure, figure").eq("profile_id", pipeline.profileId).eq("month", firstDay(month)), "[sales] targets") as unknown as {
    kind: string;
    measure: string;
    figure: number;
  }[];
  const set = new Map(rows.map((r) => [`${r.kind} ${r.measure}`, r.figure]));
  return Object.fromEntries(pipeline.profile.kinds.map((k) => [k.key, Object.fromEntries(measuresOf(pipeline).map((m) => [m, set.get(`${k.key} ${m}`) ?? null]))]));
}

/** Saves the targets given, and clears one given as null; any other stays as it is. */
export async function saveTargets(pipeline: SalesPipeline, month: string, entries: readonly TargetEntry[], by: string | null): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return { ok: false, error: "Pick a month." };
  const measures = measuresOf(pipeline);
  const known = (e: TargetEntry) => pipeline.profile.kinds.some((k) => k.key === e.kind) && measures.includes(e.measure);
  if (!entries.every(known)) return { ok: false, error: "Pick a target from the list." };
  if (entries.some((e) => e.figure !== null && (!Number.isInteger(e.figure) || e.figure < 0 || e.figure > 999))) return { ok: false, error: "A target is a whole number from 0 to 999." };
  const set = entries.flatMap((e) => (e.figure === null ? [] : [{ profile_id: pipeline.profileId, kind: e.kind, month: firstDay(month), measure: e.measure, figure: e.figure, set_by: by }]));
  if (set.length > 0) mustWrite(await salesDb.from("sales_targets").upsert(set, { onConflict: "profile_id,kind,month,measure" }), "targets");
  for (const e of entries.filter((x) => x.figure === null)) {
    const gone = salesDb.from("sales_targets").delete().eq("profile_id", pipeline.profileId).eq("month", firstDay(month)).eq("kind", e.kind).eq("measure", e.measure);
    mustWrite(await gone, "a target cleared");
  }
  return { ok: true };
}
