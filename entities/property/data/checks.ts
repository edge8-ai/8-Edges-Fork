import { zonedInstant } from "@/kernel/config/dates";
import { mustRows } from "@/kernel/data/read";
import { mustWrite, propertyDb } from "./db";

// The lists checking themselves after each complete sync. The checks are the view
// property_checks_now; this keeps what each found, differences included, not just whether it
// passed. A failing check is something to look at, never a failed sync.

export type CheckRow = { check_key: string; scope: string; expected: number | null; actual: number | null; ok: boolean; detail: Record<string, unknown> };
const COLUMNS = "check_key, scope, expected, actual, ok, detail";

/**
 * Runs the checks and keeps every row, all at one time (the insert's now()). `extra` rides in the
 * same insert (each rule's count, data/rules.ts), so the newest run, which the pages read, always
 * holds every check.
 */
export async function runChecks(extra: readonly CheckRow[]): Promise<{ checked: number; failed: CheckRow[] }> {
  const found = mustRows(await propertyDb.from("property_checks_now").select(COLUMNS), "[property] the lists' checks") as CheckRow[];
  const rows = [...found, ...extra];
  if (rows.length > 0) mustWrite(await propertyDb.from("property_checks").insert(rows), "keep the checks");
  return { checked: rows.length, failed: rows.filter((r) => !r.ok) };
}

/** Each must-do rule's count, kept with the checks. A sharp change in one is not a list that disagrees with the property system. */
export const RULE_COUNT_CHECK = "must_rule_count";
/** Whether each must-do rule has the settings it needs to run. */
export const RULE_SETTINGS_CHECK = "must_rule_settings";

export type LatestChecks = {
  at: string;
  /** The checks that did not match. */
  failed: CheckRow[];
  /** The must-do rules whose count changed sharply since yesterday. */
  rulesChanged: string[];
};

/** The newest run of the checks, for the page's own line about them. Null before the first. */
export async function readLatestChecks(): Promise<LatestChecks | null> {
  const [newest] = mustRows(
    await propertyDb.from("property_checks").select("checked_at").order("checked_at", { ascending: false }).limit(1),
    "[property] when the lists were last checked",
  ) as { checked_at: string }[];
  if (!newest) return null;
  const failed = mustRows(
    await propertyDb.from("property_checks").select(COLUMNS).eq("checked_at", newest.checked_at).eq("ok", false),
    "[property] the last checks",
  ) as CheckRow[];
  return {
    at: newest.checked_at,
    failed: failed.filter((r) => r.check_key !== RULE_COUNT_CHECK),
    rulesChanged: failed.filter((r) => r.check_key === RULE_COUNT_CHECK).map((r) => r.scope),
  };
}

/** Each scope's last count for one check before today began, where the agency works. */
export async function readLastBeforeToday(checkKey: string, day: { today: string; zone: string }): Promise<Map<string, number | null>> {
  const rows = mustRows(
    await propertyDb
      .from("property_checks")
      .select("scope, actual, checked_at")
      .eq("check_key", checkKey)
      .lt("checked_at", zonedInstant(day.today, "00:00", day.zone) ?? `${day.today}T00:00:00Z`)
      .order("checked_at", { ascending: false })
      .limit(200),
    "[property] a check's history",
  ) as { scope: string; actual: number | null }[];
  const last = new Map<string, number | null>();
  for (const r of rows) if (!last.has(r.scope)) last.set(r.scope, r.actual);
  return last;
}
