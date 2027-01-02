import { addDays } from "@/kernel/config/dates";
import { ReadFailure, mustPages, mustRows } from "@/kernel/data/read";
import { ITEM_COLUMNS, toItem, type ItemRow, type PropertyItem } from "../lib/items";
import { SCORECARD_CATEGORIES, type ScorecardCategory, type ScorecardRow, type SnapshotRow } from "../lib/scorecard";
import { HISTORY_DAYS, type TrendHistory } from "../lib/scorecard-trends";
import { propertyDb } from "./db";

// The scorecard's reads. Each raises on failure and none is cut short, so a count is never a part of one.

export async function readScorecard(): Promise<ScorecardRow[]> {
  return mustPages<ScorecardRow>("[property] the scorecard", (from, to) =>
    propertyDb.from("property_scorecard").select("team, category, n").order("team", { ascending: true, nullsFirst: true }).order("category").range(from, to),
  );
}

/** What the week-on-week table follows, for the eight weeks up to today. */
export async function readSnapshots(today: string): Promise<SnapshotRow[]> {
  return mustPages<SnapshotRow>("[property] eight weeks of snapshots", (from, to) =>
    propertyDb
      .from("property_snapshots")
      .select("day, team, category, n")
      .gte("day", addDays(today, -56))
      .in("category", ["tasks_long", "jobs_long", "dates_pushed"])
      .order("day")
      .order("team", { ascending: true, nullsFirst: true })
      .order("category")
      .range(from, to),
  );
}

/** One day's counts, or null when no snapshot was taken that day. Dates pushed is a change, not a count, so it is left out. */
export async function readSnapshotDay(day: string): Promise<ScorecardRow[] | null> {
  const rows = await mustPages<ScorecardRow>("[property] one day's snapshot", (from, to) =>
    propertyDb
      .from("property_snapshots")
      .select("team, category, n")
      .eq("day", day)
      .in("category", SCORECARD_CATEGORIES)
      .order("team", { ascending: true, nullsFirst: true })
      .order("category")
      .range(from, to),
  );
  return rows.length > 0 ? rows : null;
}

/** The items behind one team's count in one category (`team: null`: what no team holds), in the lists' own order. */
export async function readScorecardItems(team: string | null, category: ScorecardCategory): Promise<PropertyItem[]> {
  const rows = await mustPages<ItemRow>("[property] the items behind a count", (from, to) => {
    const q = propertyDb.from("property_scorecard_items").select(ITEM_COLUMNS).eq("category", category);
    return (team === null ? q.is("team", null) : q.eq("team", team))
      .order("arrears_due", { ascending: false })
      .order("legal_safety", { ascending: false })
      .order("rank", { ascending: false, nullsFirst: false })
      .order("money_at_risk", { ascending: false, nullsFirst: false })
      .order("item_date", { ascending: true, nullsFirst: false })
      .order("item_id")
      .range(from, to);
  });
  return rows.map(toItem);
}

/** Takes today's snapshot, once a day where the agency works; a second call the same day writes nothing. Returns the rows written. */
export async function takeSnapshot(): Promise<number> {
  const { data, error } = await propertyDb.rpc("property_take_snapshot");
  if (error) throw new Error(`[property] take the day's snapshot: ${error.message}`);
  return typeof data === "number" ? data : 0;
}

/** What the tiles' lines read: the days before today, and when each limit last changed. Today is the live count, so its snapshot is not read. */
export async function readTrendHistory(today: string): Promise<TrendHistory> {
  const [rows, settings] = await Promise.all([
    mustPages<TrendHistory["rows"][number]>("[property] the tiles' history", (from, to) =>
      propertyDb
        .from("property_snapshots")
        .select("day, team, category, n, taken_at")
        .gte("day", addDays(today, -HISTORY_DAYS))
        .lt("day", today)
        .in("category", SCORECARD_CATEGORIES)
        .order("day")
        .order("team", { ascending: true, nullsFirst: true })
        .order("category")
        .range(from, to),
    ),
    propertyDb
      .from("property_settings")
      .select("key, updated_at")
      .in("key", ["arrears_days", "aged_days", "quote_wait_days", "renewal_days"])
      .then((r) => mustRows(r, "[property] when the limits last changed") as { key: string; updated_at: string }[]),
  ]);
  return { rows, changedAt: Object.fromEntries(settings.map((s) => [s.key, s.updated_at])) };
}

/** The same, or null when it cannot be read: the tiles then show their counts alone, never a wrong change. Logged; anything but a failed read is a bug and raises. */
export async function readTrendHistoryOrNull(today: string): Promise<TrendHistory | null> {
  try {
    return await readTrendHistory(today);
  } catch (e) {
    if (!(e instanceof ReadFailure)) throw e;
    console.error("[property] the tiles' history could not be read:", e.message);
    return null;
  }
}
