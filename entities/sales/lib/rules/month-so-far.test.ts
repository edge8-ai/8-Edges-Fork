import { describe, expect, it } from "vitest";
import { monthSoFar } from "./month-so-far";

// The month-so-far line: won by each day's close this month, beside where an
// even month would be.

describe("monthSoFar", () => {
  it("counts up day by day to today, two wins on the 3rd and one on the 10th", () => {
    const line = monthSoFar(["2026-11-03", "2026-11-03", "2026-11-10"], 6, "2026-11-12");
    expect(line).toHaveLength(12);
    expect(line.map((p) => p.count)).toEqual([0, 0, 2, 2, 2, 2, 2, 2, 2, 3, 3, 3]);
  });

  it("leaves out last month's wins and anything after today", () => {
    const line = monthSoFar(["2026-10-31", "2026-11-02", "2026-11-25"], 6, "2026-11-20");
    expect(line[line.length - 1]).toMatchObject({ day: 20, count: 1 });
  });

  it("puts the pace line at target × day ÷ days in the month, reaching the target on the last day", () => {
    const line = monthSoFar([], 6, "2026-11-30");
    expect(line[19].pace).toBe(4);
    expect(line[29].pace).toBe(6);
  });

  it("draws no pace line with no target, and a single point on the 1st", () => {
    const line = monthSoFar(["2026-12-01"], null, "2026-12-01");
    expect(line).toEqual([{ day: 1, count: 1, pace: 0 }]);
  });
});
