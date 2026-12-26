import { addDays } from "@/kernel/config/dates";
import { eachCategory, inTeam, type ScorecardCategory, type ScorecardCounts, type SnapshotRow, type TeamChoice } from "./scorecard";

// Each tile's change against the same weekday last week, and its three-week line, from the daily
// snapshot. Today is the tile's own live count, so the line ends on the number beside it. A day with
// no snapshot is a gap, and so is one taken before the limit its tile counts by last changed: it
// counted something else. With no count a week ago there is no change to show. Pure.

/** A tile's line: today and the 21 days before it, so the same weekday last week sits a week before its end. */
const TREND_DAYS = 22;

/** Rent comes in on set days of the week, so arrears rise and fall within every week. Their line is a seven-day average; their change still compares the same weekday. */
const AVERAGE_DAYS: Partial<Record<ScorecardCategory, number>> = { arrears_long: 7 };
const WIDEST_AVERAGE = 7;

/** How far back the lines read: three weeks, and the days before them that the first average needs. */
export const HISTORY_DAYS = TREND_DAYS - 1 + WIDEST_AVERAGE - 1;

/**
 * Which way is better: fewer, for a backlog. What is booked or coming up is a workload, so its
 * change stays neutral.
 */
const WORKLOAD: ReadonlySet<ScorecardCategory> = new Set(["inspections_week", "moves_soon", "renewals"]);

/** The setting each category counts by (property_scorecard_items; renewals by how far ahead they are listed). */
const SETTING_OF: Partial<Record<ScorecardCategory, string>> = {
  arrears_long: "arrears_days",
  tasks_long: "aged_days",
  jobs_long: "aged_days",
  quotes_waiting: "quote_wait_days",
  renewals: "renewal_days",
};

/** The snapshots the lines read, with when each day's was taken, and when each setting last changed. */
export type TrendHistory = { rows: (SnapshotRow & { taken_at: string })[]; changedAt: Record<string, string> };

export type TileTrend = {
  /** One figure a day, oldest first, today's live count last; null where no snapshot counts it. Over `averageDays` days where that is more than one. */
  line: (number | null)[];
  /** The count on the same weekday last week; null when there is none to compare with. */
  weekAgo: number | null;
  /** Which way is good, or null for a workload. */
  better: "down" | null;
  averageDays: number;
};

export type ScorecardTrends = {
  /** The line's days, oldest first; the last is today. */
  days: string[];
  /** The day each change is against: "last Sunday". */
  against: string;
  tiles: Record<ScorecardCategory, TileTrend>;
};

const WEEKDAY_NAME = new Intl.DateTimeFormat("en-GB", { weekday: "long", timeZone: "UTC" });

/** Each tile's line and the count it is compared with, for the agency or one team as its tiles count. */
export function scorecardTrends(history: TrendHistory, choice: TeamChoice, now: { day: string; totals: ScorecardCounts }): ScorecardTrends {
  // A day has a snapshot when any row was taken for it; a team's sums are over its own rows.
  const takenAt = new Map<string, number>();
  const sums = new Map<string, number>();
  for (const r of history.rows) {
    const at = Date.parse(r.taken_at);
    takenAt.set(r.day, Math.min(at, takenAt.get(r.day) ?? at));
    const key = `${r.day} ${r.category}`;
    if (inTeam(choice, r.team)) sums.set(key, (sums.get(key) ?? 0) + r.n);
  }
  const count = (day: string, category: ScorecardCategory): number | null => {
    if (day === now.day) return now.totals[category];
    const at = takenAt.get(day);
    if (at === undefined) return null;
    const setting = SETTING_OF[category];
    const changed = setting === undefined ? undefined : history.changedAt[setting];
    if (changed !== undefined && at < Date.parse(changed)) return null;
    return sums.get(`${day} ${category}`) ?? 0;
  };
  const days = Array.from({ length: TREND_DAYS }, (_, i) => addDays(now.day, i - (TREND_DAYS - 1)));
  const tile = (category: ScorecardCategory): TileTrend => {
    const averageDays = AVERAGE_DAYS[category] ?? 1;
    const line = days.map((day) => {
      const known = Array.from({ length: averageDays }, (_, k) => count(addDays(day, -k), category)).filter((v): v is number => v !== null);
      return known.length === averageDays ? known.reduce((a, b) => a + b, 0) / averageDays : null;
    });
    return { line, weekAgo: count(addDays(now.day, -7), category), better: WORKLOAD.has(category) ? null : "down", averageDays };
  };
  return { days, against: `last ${WEEKDAY_NAME.format(new Date(`${now.day}T00:00:00Z`))}`, tiles: eachCategory(tile) };
}
