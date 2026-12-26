import { describe, expect, it } from "vitest";
import { PROFILE } from "../__fixtures__/profile";
import { followUpChoices, monthName } from "./follow-up-choices";

describe("followUpChoices", () => {
  // Friday 20 November 2026; Monday the 23rd is a holiday.
  const choices = followUpChoices(PROFILE, "2026-11-20", new Set(["2026-11-23"]));

  it("offers four near days, each with the working day it lands on", () => {
    expect(choices.picks.map((p) => [p.label, p.on])).toEqual([
      ["Tomorrow", "Tue 24 Nov"],
      ["Monday", "Tue 24 Nov"],
      ["Next week", "Fri 27 Nov"],
      ["In 2 weeks", "Fri 4 Dec"],
    ]);
  });

  it("offers this month and the eleven after it, a month begun landing on the next working day", () => {
    expect(choices.months).toHaveLength(12);
    expect(choices.months[0]).toEqual({ value: "2026-11-01", label: "November 2026", on: "Tue 24 Nov" });
    expect(choices.months[2]).toEqual({ value: "2027-01-01", label: "January 2027", on: "Fri 1 Jan" });
    expect(choices.months[11].value).toBe("2027-10-01");
  });
});

describe("monthName", () => {
  it("is the month in full, with its year", () => {
    expect(monthName("2027-02-01")).toBe("February 2027");
  });
});
