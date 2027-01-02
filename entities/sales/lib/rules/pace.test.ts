import { describe, expect, it } from "vitest";
import { daysInMonth, pace } from "./pace";

// Pace against a monthly target. The pace mark is target × day of the month ÷
// days in the month, today counted as gone. "A week" is Monday to Friday.
// 20 Nov 2026 is a Friday; 1 Nov 2026 a Sunday; 31 Jan 2027 a Sunday.

describe("pace", () => {
  it("is on pace at 4 of 6 on day 20 of 30, with 2 to go over the 7 working days left", () => {
    expect(pace(4, 6, "2026-11-20")).toEqual({
      status: "on_pace",
      paceNow: 4,
      expectedNow: 4,
      behindBy: 0,
      toGo: 2,
      perWeek: 1.4,
      daysToGo: 10,
    });
  });

  it("is 1 behind pace at 3 of 6 on day 20 of 30", () => {
    const at = pace(3, 6, "2026-11-20");
    expect(at.status).toBe("behind");
    expect(at.behindBy).toBe(1);
    expect(at.toGo).toBe(3);
    expect(at.perWeek).toBe(2.1);
  });

  it("is on pace when ahead of it", () => {
    expect(pace(5, 6, "2026-11-20").status).toBe("on_pace");
  });

  it("counts only whole ones short: 2 of 5 on day 20 of 30 (pace 3.33) is 1 behind, not 1.33", () => {
    const at = pace(2, 5, "2026-11-20");
    expect(at.paceNow).toBeCloseTo(3.333, 3);
    expect(at.expectedNow).toBe(3);
    expect(at.behindBy).toBe(1);
  });

  it("on the month's 1st counts the 1st as gone: a target of 6 expects nobody behind, a target of 30 expects one", () => {
    const six = pace(0, 6, "2026-11-01");
    expect(six.paceNow).toBeCloseTo(0.2, 5);
    expect(six.status).toBe("on_pace");
    expect(six.daysToGo).toBe(29);
    expect(six.perWeek).toBe(1.4); // 6 over the 21 working days of November
    expect(pace(0, 30, "2026-11-01")).toMatchObject({ status: "behind", expectedNow: 1, behindBy: 1 });
  });

  it("on the month's last day expects the whole target, with no days to go", () => {
    expect(pace(5, 6, "2026-11-30")).toMatchObject({ status: "behind", paceNow: 6, behindBy: 1, toGo: 1, perWeek: 1, daysToGo: 0 });
  });

  it("works on a 28-day month: day 14 of February 2026 is half the target", () => {
    expect(pace(2, 4, "2026-02-14")).toMatchObject({ status: "on_pace", paceNow: 2, daysToGo: 14 });
    expect(pace(4, 4, "2026-02-28")).toMatchObject({ status: "reached", daysToGo: 0 });
  });

  it("works on a 31-day month: 1 December asks 1 of 31, the 31st asks all of it", () => {
    expect(pace(0, 31, "2026-12-01")).toMatchObject({ paceNow: 1, expectedNow: 1, status: "behind", daysToGo: 30 });
    expect(pace(4, 5, "2026-12-31")).toMatchObject({ paceNow: 5, status: "behind", behindBy: 1, daysToGo: 0 });
  });

  it("with no working day left (the 31st a Sunday), the week's rate is all that is left", () => {
    expect(pace(2, 4, "2027-01-31").perWeek).toBe(2);
  });

  it("treats a 0 target as reached: nothing to go, never behind, no divide by zero", () => {
    expect(pace(0, 0, "2026-11-20")).toEqual({ status: "reached", paceNow: 0, expectedNow: 0, behindBy: 0, toGo: 0, perWeek: 0, daysToGo: 10 });
    expect(pace(2, 0, "2026-11-30").status).toBe("reached");
  });

  it("says Target reached once the target is met or passed, with nothing to go", () => {
    expect(pace(6, 6, "2026-11-10")).toMatchObject({ status: "reached", toGo: 0, perWeek: 0, behindBy: 0 });
    expect(pace(7, 6, "2026-11-20")).toMatchObject({ status: "reached", toGo: 0 });
  });

  it("says No target set when there is none, and invents nothing", () => {
    expect(pace(3, null, "2026-11-20")).toEqual({ status: "no_target", paceNow: 0, expectedNow: 0, behindBy: 0, toGo: 0, perWeek: 0, daysToGo: 10 });
  });
});

describe("daysInMonth", () => {
  it("knows 28, 29, 30 and 31", () => {
    expect(daysInMonth("2026-02-10")).toBe(28);
    expect(daysInMonth("2028-02-10")).toBe(29);
    expect(daysInMonth("2026-11-20")).toBe(30);
    expect(daysInMonth("2026-12-01")).toBe(31);
  });
});
