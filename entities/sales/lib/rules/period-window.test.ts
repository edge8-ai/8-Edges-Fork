import { describe, expect, it } from "vitest";
import { inWindow, periodWindow } from "./period-window";

// The dashboard's period: the last 30 days, this quarter or this year, ending
// today. Quarters and years are the calendar's.

describe("periodWindow", () => {
  it("takes the last 30 days as today and the 29 before it", () => {
    expect(periodWindow("30d", "2026-11-21")).toEqual({ from: "2026-10-23", to: "2026-11-21", label: "last 30 days" });
  });

  it("starts this quarter on the first of its first month", () => {
    expect(periodWindow("quarter", "2026-11-21").from).toBe("2026-10-01");
    expect(periodWindow("quarter", "2026-03-31").from).toBe("2026-01-01");
    expect(periodWindow("quarter", "2026-04-01").from).toBe("2026-04-01");
    expect(periodWindow("quarter", "2026-09-15").from).toBe("2026-07-01");
  });

  it("starts this year on 1 January", () => {
    expect(periodWindow("year", "2026-11-21")).toEqual({ from: "2026-01-01", to: "2026-11-21", label: "this year" });
  });

  it("crosses a year back for the last 30 days in early January", () => {
    expect(periodWindow("30d", "2027-01-05").from).toBe("2026-12-07");
  });
});

describe("inWindow", () => {
  const w = periodWindow("quarter", "2026-11-21");

  it("includes both ends and nothing outside them", () => {
    expect(inWindow("2026-10-01", w)).toBe(true);
    expect(inWindow("2026-11-21", w)).toBe(true);
    expect(inWindow("2026-09-30", w)).toBe(false);
    expect(inWindow("2026-11-22", w)).toBe(false);
  });

  it("never holds a date that is missing", () => {
    expect(inWindow(undefined, w)).toBe(false);
    expect(inWindow(null, w)).toBe(false);
  });
});
