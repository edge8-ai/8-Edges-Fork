import { dayMonth } from "@/kernel/config/dates";
import { placeOf } from "./address";
import type { MustDoRow } from "./must";

// Records that look finished in real life but are still open in the property system: a tenancy still
// active long after its move-out date, and a tenant far behind with no arrears task. Such a row is a
// record to correct, not a step to do, so it has no tick: it opens the property system, and leaves
// at the next sync once the record is right. Nothing is stored. Pure; the reads are data/stale.ts's.

/** A tenancy still active this many days after its move-out date is checked. */
export const STALE_TENANCY_DAYS = 60;
/** A tenant this many days behind with no arrears task is checked, not chased. */
export const STALE_ARREARS_DAYS = 90;

/** An arrears must do far behind with no arrears task. No notice is the step for it, so it leaves Must do and shows here. */
export function isStaleArrears(r: Pick<MustDoRow, "rule_key" | "task_id" | "days_behind">): boolean {
  return r.rule_key === "arrears" && !r.task_id && r.days_behind !== null && r.days_behind >= STALE_ARREARS_DAYS;
}

export type StaleTenancy = { tenancyId: string; unitId: string | null; address: string | null; movedOutOn: string; daysSince: number; ownerName: string | null };
export type StaleArrears = {
  tenancyId: string;
  unitId: string | null;
  address: string | null;
  tenantName: string | null;
  amount: number | null;
  daysBehind: number;
  ownerName: string | null;
};

/** One record to check. */
export type StaleRow = {
  id: string;
  kind: "check_tenancy" | "check_arrears";
  unitId: string | null;
  place: string;
  /** The property's manager, on a row somebody who covers sees for someone else's record. */
  manager: string | null;
  line: string;
  /** What to put right. */
  fix: string;
  clock: string;
  days: number;
};

/** The records to check, longest open first. `system` and `money` are the phrasebook's. */
export function staleRows(found: { tenancies: readonly StaleTenancy[]; arrears: readonly StaleArrears[] }, words: { system: string; money: (n: number) => string }): StaleRow[] {
  const tenancies = found.tenancies.map(
    (t): StaleRow => ({
      id: `check_tenancy:${t.tenancyId}`,
      kind: "check_tenancy",
      unitId: t.unitId,
      place: placeOf(t.address),
      manager: t.ownerName,
      line: `Moved out ${dayMonth(t.movedOutOn)} and the tenancy is still active`,
      fix: `Close the tenancy in ${words.system}, or correct the move-out date`,
      clock: `${t.daysSince} days`,
      days: t.daysSince,
    }),
  );
  const arrears = found.arrears.map((a): StaleRow => {
    const owed = a.amount !== null && a.amount > 0 ? ` (${words.money(a.amount)})` : "";
    return {
      id: `check_arrears:${a.tenancyId}`,
      kind: "check_arrears",
      unitId: a.unitId,
      place: placeOf(a.address),
      manager: a.ownerName,
      line: `${a.tenantName ?? "The tenant"} is ${a.daysBehind} days behind${owed} with no arrears task`,
      fix: "Check whether this tenancy has ended: close it, or start an arrears task and the notice comes back to Must do",
      clock: `${a.daysBehind} days behind`,
      days: a.daysBehind,
    };
  });
  return [...tenancies, ...arrears].sort((a, b) => b.days - a.days || a.id.localeCompare(b.id));
}

/** How many of each, in a line: "3 · 2 tenancies still open, 1 arrears". */
export function staleTally(rows: readonly StaleRow[]): string {
  const t = rows.filter((r) => r.kind === "check_tenancy").length;
  const a = rows.length - t;
  const parts = [t > 0 && `${t} ${t === 1 ? "tenancy" : "tenancies"} still open`, a > 0 && `${a} arrears`].filter(Boolean);
  return parts.length === 0 ? "0" : `${rows.length} · ${parts.join(", ")}`;
}
