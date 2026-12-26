import { describe, expect, it } from "vitest";
import { SCORECARD_CATEGORIES, scorecardSections, scorecardTotals, teamRows, weekOnWeek, type SnapshotRow } from "./scorecard";

// Invented teams and counts.
const rows = [
  { team: "Blue Team", category: "tasks_long", n: 13 },
  { team: "Green Team", category: "tasks_long", n: 30 },
  { team: null, category: "tasks_long", n: 3 },
  { team: "Green Team", category: "arrears_long", n: 2 },
  { team: "Blue Team", category: "something_new", n: 99 },
];

describe("scorecardSections", () => {
  it("says the agency's own numbers, and lists every category once", () => {
    const s = scorecardSections({ longDays: 40, arrearsDays: 9, quoteDays: 12, renewalDays: 70 });
    expect(s.map((x) => x.name)).toEqual(["Arrears", "Tasks", "Jobs", "Quotes", "Inspections", "Leases"]);
    expect(s[0].cards[0].label).toBe("Rent arrears 9+ days");
    expect(s[1].cards[0].label).toBe("Tasks overdue 40+ days");
    expect(s[5].cards[1].sub).toBe("within 70 days or past");
    expect(new Set(SCORECARD_CATEGORIES).size).toBe(11);
  });
});

describe("scorecardTotals", () => {
  it("totals the agency, what no team holds included, and ignores a category it does not know", () => {
    const t = scorecardTotals(rows, "all");
    expect([t.tasks_long, t.arrears_long, t.renewals]).toEqual([46, 2, 0]);
  });

  it("keeps one team's, or what no team holds", () => {
    expect(scorecardTotals(rows, { team: "Blue Team" }).tasks_long).toBe(13);
    expect(scorecardTotals(rows, { team: null }).tasks_long).toBe(3);
  });
});

describe("teamRows", () => {
  it("lists the teams, most tasks long overdue first, and closes with what no team holds, so its total is the scorecard's", () => {
    const grid = teamRows(rows, null);
    expect(grid.map((r) => r.team)).toEqual(["Green Team", "Blue Team", null]);
    expect(grid[0].change.tasks_long).toBeNull();
    expect(grid.reduce((n, r) => n + r.counts.tasks_long, 0)).toBe(scorecardTotals(rows, "all").tasks_long);
    // With every count held by a team there is no such row.
    expect(teamRows(rows.filter((r) => r.team), null).map((r) => r.team)).toEqual(["Green Team", "Blue Team"]);
  });

  it("says each cell's change since the snapshot a week ago", () => {
    const grid = teamRows(rows, [{ team: "Blue Team", category: "tasks_long", n: 15 }, { team: "Green Team", category: "tasks_long", n: 30 }]);
    expect(grid.find((r) => r.team === "Blue Team")?.change.tasks_long).toBe(-2);
    expect(grid.find((r) => r.team === "Green Team")?.change).toMatchObject({ tasks_long: 0, arrears_long: 2 });
  });
});

describe("weekOnWeek", () => {
  const snap = (day: string, team: string | null, category: string, n: number): SnapshotRow => ({ day, team, category, n });

  it("compares the newest snapshot with the one seven days before, for one team", () => {
    const w = weekOnWeek(
      [
        snap("2026-11-06", "Blue Team", "tasks_long", 10),
        snap("2026-11-06", "Green Team", "tasks_long", 50),
        snap("2026-11-13", "Blue Team", "tasks_long", 7),
        snap("2026-11-13", "Green Team", "tasks_long", 45),
        snap("2026-11-10", "Blue Team", "dates_pushed", 2),
        snap("2026-11-13", "Blue Team", "dates_pushed", 1),
        snap("2026-11-06", "Blue Team", "dates_pushed", 5),
      ],
      { team: "Blue Team" },
    );
    expect(w.tasks_long).toEqual({ today: 7, lastWeek: 10 });
    // Pushed is the seven days up to the newest: 10 and 13 Nov, not 6 Nov.
    expect(w.dates_pushed.today).toBe(3);
    expect(w.since).toBe("2026-11-06");
    expect(w.series).toEqual([{ day: "2026-11-06", n: 10 }, { day: "2026-11-10", n: 0 }, { day: "2026-11-13", n: 7 }]);
  });

  it("says there is no last week rather than zero, before a week of snapshots", () => {
    expect(weekOnWeek([snap("2026-11-07", "Blue Team", "tasks_long", 4)], "all").tasks_long).toEqual({ today: 4, lastWeek: null });
  });

  it("takes today from the live counts, against the snapshot seven days before today, with or without today's", () => {
    const history = [snap("2026-11-12", "Blue Team", "jobs_long", 20), snap("2026-11-19", "Blue Team", "jobs_long", 17), snap("2026-11-19", "Blue Team", "dates_pushed", 4)];
    const now = { day: "2026-11-19", tasks_long: 31, jobs_long: 16 };
    const w = weekOnWeek(history, "all", now);
    expect(w.jobs_long).toEqual({ today: 16, lastWeek: 20 });
    expect(w.tasks_long).toEqual({ today: 31, lastWeek: 0 });
    expect(w.dates_pushed.today).toBe(4);
    expect(weekOnWeek(history.slice(0, 1), "all", now).jobs_long).toEqual({ today: 16, lastWeek: 20 });
  });

  it("has nothing before the first snapshot", () => {
    const w = weekOnWeek([], "all");
    expect([w.since, w.tasks_long.today, w.dates_pushed.today]).toEqual([null, null, null]);
    expect(w.series).toEqual([]);
  });
});
