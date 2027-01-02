import { addDays } from "@/kernel/config/dates";

// What to look at across the agency: counts by category, each team's own, the week's change, and
// the few figures worth following from week to week. The counts are property_scorecard's and the
// history is property_snapshots'; nothing here is counted by person. The labels say the numbers
// the views use, because both come from property_limits. Each tile's three-week line is
// scorecard-trends.ts's, which imports from here. Pure; data/scorecard.ts reads.

export type ScorecardCategory =
  | "arrears_long"
  | "tasks_long"
  | "tasks_high"
  | "jobs_long"
  | "jobs_undated"
  | "quotes_overdue"
  | "quotes_waiting"
  | "inspections_past"
  | "inspections_week"
  | "moves_soon"
  | "renewals";

/** What the agency decided the counts mean, and the day it is where the agency works. */
export type Limits = { today: string; zone: string; longDays: number; arrearsDays: number; quoteDays: number; renewalDays: number };

type Card = { key: ScorecardCategory; label: string; sub: string };

/** The scorecard's sections and rows, in order, labelled with the agency's own numbers. */
export function scorecardSections(r: Pick<Limits, "longDays" | "arrearsDays" | "quoteDays" | "renewalDays">): { name: string; cards: Card[] }[] {
  return [
    { name: "Arrears", cards: [{ key: "arrears_long", label: `Rent arrears ${r.arrearsDays}+ days`, sub: "days behind on rent" }] },
    {
      name: "Tasks",
      cards: [
        { key: "tasks_long", label: `Tasks overdue ${r.longDays}+ days`, sub: "long overdue" },
        { key: "tasks_high", label: "High-priority tasks overdue", sub: "marked high in the property system" },
      ],
    },
    {
      name: "Jobs",
      cards: [
        { key: "jobs_long", label: `Jobs overdue ${r.longDays}+ days`, sub: "long overdue" },
        { key: "jobs_undated", label: "Jobs with no due date", sub: "open, undated" },
      ],
    },
    {
      name: "Quotes",
      cards: [
        { key: "quotes_overdue", label: "Quotes overdue", sub: "past their due date" },
        { key: "quotes_waiting", label: `Quotes waiting ${r.quoteDays}+ days`, sub: "no due date" },
      ],
    },
    {
      name: "Inspections",
      cards: [
        { key: "inspections_past", label: "Inspections past due", sub: "not done" },
        { key: "inspections_week", label: "Inspections booked, week ahead", sub: "the next 7 days" },
      ],
    },
    {
      name: "Leases",
      cards: [
        { key: "moves_soon", label: "Move-outs and move-ins, next 14 days", sub: "by move date" },
        { key: "renewals", label: "Lease renewals", sub: `within ${r.renewalDays} days or past` },
      ],
    },
  ];
}

export const SCORECARD_CATEGORIES: readonly ScorecardCategory[] = scorecardSections({ longDays: 0, arrearsDays: 0, quoteDays: 0, renewalDays: 0 }).flatMap((s) =>
  s.cards.map((c) => c.key),
);
export const isScorecardCategory = (v: unknown): v is ScorecardCategory => typeof v === "string" && (SCORECARD_CATEGORIES as readonly string[]).includes(v);

/** The whole agency, or one team; `team: null` is what no team holds. */
export type TeamChoice = "all" | { team: string | null };
export const inTeam = (choice: TeamChoice, team: string | null) => choice === "all" || choice.team === team;

export type ScorecardRow = { team: string | null; category: string; n: number };
export type ScorecardCounts = Record<ScorecardCategory, number>;

/** One figure for every category. */
export const eachCategory = <T>(of: (c: ScorecardCategory) => T) => Object.fromEntries(SCORECARD_CATEGORIES.map((c) => [c, of(c)])) as Record<ScorecardCategory, T>;

/** The scorecard for the agency or one team, from the view's rows. A category it does not know is ignored. */
export function scorecardTotals(rows: readonly ScorecardRow[], choice: TeamChoice): ScorecardCounts {
  const totals = eachCategory(() => 0);
  for (const r of rows) if (isScorecardCategory(r.category) && inTeam(choice, r.team)) totals[r.category] += r.n;
  return totals;
}

export type TeamRow = {
  team: string | null;
  counts: ScorecardCounts;
  /** Today's count less the snapshot a week ago, per category; null with no snapshot that day. */
  change: Record<ScorecardCategory, number | null>;
};

/**
 * The weekly meeting's grid: a row for each team with any count, the most tasks long overdue first,
 * and each cell's change since the snapshot a week ago when there is one. What no team holds closes
 * the grid as its own row, so the grid's total is the scorecard's.
 */
export function teamRows(rows: readonly ScorecardRow[], weekAgo: readonly ScorecardRow[] | null): TeamRow[] {
  const rowOf = (team: string | null): TeamRow => {
    const counts = scorecardTotals(rows, { team });
    const before = weekAgo ? scorecardTotals(weekAgo, { team }) : null;
    return { team, counts, change: eachCategory((c) => (before ? counts[c] - before[c] : null)) };
  };
  const teams = [...new Set(rows.flatMap((r) => (r.team === null ? [] : [r.team])))];
  const listed = teams.map(rowOf).sort((a, b) => b.counts.tasks_long - a.counts.tasks_long || (a.team as string).localeCompare(b.team as string));
  const none = rowOf(null);
  return SCORECARD_CATEGORIES.every((c) => none.counts[c] === 0) ? listed : [...listed, none];
}

export type SnapshotRow = ScorecardRow & { day: string };

/** The categories followed from week to week: what is long overdue, and dates moved later. */
export type TrendCategory = "tasks_long" | "jobs_long" | "dates_pushed";

export type WeekOnWeek = Record<TrendCategory, { today: number | null; lastWeek: number | null }> & {
  /** The first day a snapshot exists, or null before the first. */
  since: string | null;
  /** Tasks long overdue on each snapshot's day, for the line. */
  series: { day: string; n: number }[];
};

/**
 * This week against last for the agency or one team. With `now` (the page's live counts, the same as
 * the scorecard's), the first column is those counts and last week is the snapshot seven days before
 * `now.day`, so the two never disagree; without it, the newest snapshot stands for today. Dates
 * pushed is summed over the seven days up to the newest. A missing snapshot reads as null, never 0.
 */
export function weekOnWeek(rows: readonly SnapshotRow[], choice: TeamChoice, now?: { day: string; tasks_long: number; jobs_long: number }): WeekOnWeek {
  const kept = rows.filter((r) => inTeam(choice, r.team));
  const days = [...new Set(rows.map((r) => r.day))].sort();
  const newest = days.at(-1) ?? null;
  const sum = (of: readonly SnapshotRow[]) => of.reduce((n, r) => n + r.n, 0);
  const sumOn = (day: string | null, category: TrendCategory) => (day && days.includes(day) ? sum(kept.filter((r) => r.day === day && r.category === category)) : null);
  const from = now?.day ?? newest;
  const weekAgo = from ? addDays(from, -7) : null;
  const pushed = newest ? sum(kept.filter((r) => r.category === "dates_pushed" && r.day > addDays(newest, -7) && r.day <= newest)) : null;
  return {
    since: days[0] ?? null,
    tasks_long: { today: now ? now.tasks_long : sumOn(newest, "tasks_long"), lastWeek: sumOn(weekAgo, "tasks_long") },
    jobs_long: { today: now ? now.jobs_long : sumOn(newest, "jobs_long"), lastWeek: sumOn(weekAgo, "jobs_long") },
    dates_pushed: { today: pushed, lastWeek: null },
    series: days.map((day) => ({ day, n: sumOn(day, "tasks_long") ?? 0 })),
  };
}
