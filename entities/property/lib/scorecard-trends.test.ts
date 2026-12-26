import { addDays } from "@/kernel/config/dates";
import { describe, expect, it } from "vitest";
import { eachCategory } from "./scorecard";
import { scorecardTrends, type TrendHistory } from "./scorecard-trends";

// Invented counts with a simple shape, so an expected figure can be worked out by hand: tasks climb
// by one a day from 1, and arrears are 70 on the first of every seven days and 0 on the other six.
const FIRST = "2026-11-02";
const TODAY = "2026-11-29";
const DAYS = Array.from({ length: 27 }, (_, i) => addDays(FIRST, i));
const rowsFor = (skip: string[] = []) =>
  DAYS.flatMap((day, i) => {
    const taken_at = `${day}T01:00:00+00:00`;
    return skip.includes(day)
      ? []
      : [
          { day, team: "Blue Team", category: "tasks_long", n: i + 1, taken_at },
          { day, team: "Blue Team", category: "arrears_long", n: i % 7 === 0 ? 70 : 0, taken_at },
        ];
  });
const now = { day: TODAY, totals: { ...eachCategory(() => 0), tasks_long: 28, arrears_long: 7 } };

describe("scorecardTrends", () => {
  it("draws today and the 21 days before it, ending on the tile's live count, against the same weekday last week", () => {
    const t = scorecardTrends({ rows: rowsFor(), changedAt: {} }, "all", now);
    expect(t.days).toHaveLength(22);
    expect([t.days[0], t.days[21]]).toEqual(["2026-11-08", TODAY]);
    expect(t.against).toBe("last Sunday");
    expect(t.tiles.tasks_long.line).toEqual(Array.from({ length: 22 }, (_, i) => i + 7));
    expect(t.tiles.tasks_long).toMatchObject({ weekAgo: 21, averageDays: 1, better: "down" });
    expect(t.tiles.renewals.better).toBeNull();
  });

  it("averages arrears over seven days for the line, and compares its own count with the same weekday", () => {
    const { arrears_long: tile } = scorecardTrends({ rows: rowsFor(), changedAt: {} }, "all", now).tiles;
    expect(tile.averageDays).toBe(7);
    expect(tile.weekAgo).toBe(0);
    // Any seven days in a row hold one 70, so the average is 10; the last seven end on today's live 7.
    expect(tile.line.slice(0, 21)).toEqual(Array(21).fill(10));
    expect(tile.line[21]).toBe(11);
  });

  it("leaves a gap where a snapshot was taken before the limit it counts by last changed", () => {
    // Changed on 9 Nov, after that day's snapshot, so the first whole week of the new count ends on 16 Nov.
    const t = scorecardTrends({ rows: rowsFor(), changedAt: { arrears_days: "2026-11-09T05:00:00+00:00" } }, "all", now);
    expect(t.tiles.arrears_long.line.slice(0, 9)).toEqual([null, null, null, null, null, null, null, null, 10]);
    expect(t.tiles.tasks_long.line[0]).toBe(7);
  });

  it("leaves a day with no snapshot as a gap, never a zero, and has nothing to compare when a week ago is one", () => {
    const t = scorecardTrends({ rows: rowsFor(["2026-11-22"]), changedAt: {} }, "all", now);
    expect(t.tiles.tasks_long.weekAgo).toBeNull();
    expect(t.tiles.tasks_long.line.slice(13, 16)).toEqual([20, null, 22]);
    // Every seven days holding 22 Nov is a gap in the average; 23 to 29 Nov is whole.
    expect(t.tiles.arrears_long.line.slice(14, 21)).toEqual(Array(7).fill(null));
    expect(t.tiles.arrears_long.line[21]).toBe(11);
  });

  it("counts one team as its tiles do, and a snapshot day it held none of as zero", () => {
    const taken_at = "2026-11-22T01:00:00+00:00";
    const history: TrendHistory = {
      rows: [
        { day: "2026-11-22", team: "Blue Team", category: "tasks_long", n: 7, taken_at },
        { day: "2026-11-22", team: "Green Team", category: "tasks_long", n: 50, taken_at },
        { day: "2026-11-22", team: null, category: "tasks_long", n: 3, taken_at },
      ],
      changedAt: {},
    };
    const today = { day: TODAY, totals: { ...eachCategory(() => 0), tasks_long: 9 } };
    const blue = scorecardTrends(history, { team: "Blue Team" }, today).tiles;
    expect([blue.tasks_long.weekAgo, blue.jobs_long.weekAgo]).toEqual([7, 0]);
    expect([blue.tasks_long.line[13], blue.tasks_long.line[21]]).toEqual([null, 9]);
    expect(scorecardTrends(history, "all", today).tiles.tasks_long.weekAgo).toBe(60);
  });
});
