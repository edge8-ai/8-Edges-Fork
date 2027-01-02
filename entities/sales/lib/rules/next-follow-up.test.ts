import { describe, expect, it } from "vitest";
import { PROFILE, profileWith } from "../__fixtures__/profile";
import { nextFollowUp } from "./next-follow-up";

// When the next follow-up falls. Every date is a working day: weekends and the
// public holidays passed in are skipped, and no follow-up lands today or
// earlier. 20 Nov 2026 is a Friday.

const NONE = new Set<string>();
const HOLIDAYS = new Set(["2026-12-25", "2026-12-28", "2027-01-01"]);

describe("nextFollowUp by the profile's days", () => {
  it("makes the first call one working day after a new one, so Friday's is Monday", () => {
    expect(nextFollowUp({ after: "new" }, PROFILE, "2026-11-19", NONE)).toBe("2026-11-20");
    expect(nextFollowUp({ after: "new" }, PROFILE, "2026-11-20", NONE)).toBe("2026-11-23");
  });

  it("follows up each stage's own days after it is reached", () => {
    expect(nextFollowUp({ reaching: "quoted" }, PROFILE, "2026-11-18", NONE)).toBe("2026-11-23");
    expect(nextFollowUp({ reaching: "contract" }, PROFILE, "2026-11-19", NONE)).toBe("2026-11-23");
  });

  it("says nothing for a stage the profile sets no follow-up at", () => {
    expect(nextFollowUp({ reaching: "survey" }, PROFILE, "2026-11-18", NONE)).toBeNull();
  });

  it("skips public holidays", () => {
    expect(nextFollowUp({ after: "new" }, PROFILE, "2026-12-24", HOLIDAYS)).toBe("2026-12-29");
  });

  it("follows the profile it is given, and never lands today when that says 0 days", () => {
    const days = (n: number) => profileWith({ followUpWorkdays: { new: n, reaching: { quoted: n } } });
    expect(nextFollowUp({ after: "new" }, days(2), "2026-11-20", NONE)).toBe("2026-11-24");
    expect(nextFollowUp({ after: "new" }, days(0), "2026-11-20", NONE)).toBe("2026-11-23");
    expect(nextFollowUp({ reaching: "quoted" }, days(0), "2026-11-20", NONE)).toBe("2026-11-23");
  });
});

describe("nextFollowUp from a choice when a follow-up is ticked off", () => {
  it("rolls a Wednesday's follow-up to tomorrow, Monday, next week or in 2 weeks", () => {
    const wednesday = "2026-11-18";
    expect(nextFollowUp({ pick: "tomorrow" }, PROFILE, wednesday, NONE)).toBe("2026-11-19");
    expect(nextFollowUp({ pick: "monday" }, PROFILE, wednesday, NONE)).toBe("2026-11-23");
    expect(nextFollowUp({ pick: "next_week" }, PROFILE, wednesday, NONE)).toBe("2026-11-25");
    expect(nextFollowUp({ pick: "two_weeks" }, PROFILE, wednesday, NONE)).toBe("2026-12-02");
  });

  it("makes Friday's tomorrow the next working day, Monday", () => {
    expect(nextFollowUp({ pick: "tomorrow" }, PROFILE, "2026-11-20", NONE)).toBe("2026-11-23");
  });

  it("takes Monday as the next one: a week on from a Monday, the next day from a Sunday", () => {
    expect(nextFollowUp({ pick: "monday" }, PROFILE, "2026-11-23", NONE)).toBe("2026-11-30");
    expect(nextFollowUp({ pick: "monday" }, PROFILE, "2026-11-22", NONE)).toBe("2026-11-23");
  });

  it("moves a week on that lands on a holiday to the next working day", () => {
    expect(nextFollowUp({ pick: "next_week" }, PROFILE, "2026-12-18", HOLIDAYS)).toBe("2026-12-29");
  });

  it("brings it back on the first working day of the month they chose", () => {
    expect(nextFollowUp({ month: "2027-02-01" }, PROFILE, "2026-11-20", HOLIDAYS)).toBe("2027-02-01");
    expect(nextFollowUp({ month: "2027-01-01" }, PROFILE, "2026-11-20", HOLIDAYS)).toBe("2027-01-04");
  });

  it("makes a month that has already begun the next working day, never today", () => {
    expect(nextFollowUp({ month: "2026-11-01" }, PROFILE, "2026-11-20", NONE)).toBe("2026-11-23");
  });
});

describe("nextFollowUp on a day the step names", () => {
  it("keeps a working day as it is, today included", () => {
    expect(nextFollowUp({ on: "2026-11-25" }, PROFILE, "2026-11-20", NONE)).toBe("2026-11-25");
    expect(nextFollowUp({ on: "2026-11-20" }, PROFILE, "2026-11-20", NONE)).toBe("2026-11-20");
  });

  it("moves a weekend or a holiday to the next working day", () => {
    expect(nextFollowUp({ on: "2026-11-21" }, PROFILE, "2026-11-20", NONE)).toBe("2026-11-23");
    expect(nextFollowUp({ on: "2026-12-25" }, PROFILE, "2026-11-20", HOLIDAYS)).toBe("2026-12-29");
  });

  it("never lands before today", () => {
    expect(nextFollowUp({ on: "2026-11-18" }, PROFILE, "2026-11-20", NONE)).toBe("2026-11-20");
  });
});
