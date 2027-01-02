import { describe, expect, it } from "vitest";
import { covers, dueBy, EVERYONE } from "./due";

describe("dueBy", () => {
  it("is the follow-up date, or nothing when there is no date at all", () => {
    expect(dueBy("2026-11-20", null, null)).toEqual({ on: "2026-11-20", reason: "follow_up" });
    expect(dueBy(null, null, "2026-11-20")).toBeNull();
  });

  it("is the customer's month when that comes first, or is all there is", () => {
    expect(dueBy("2027-03-01", "2027-01-04", "2026-11-20")).toEqual({ on: "2027-01-04", reason: "timing" });
    expect(dueBy(null, "2027-02-01", null)).toEqual({ on: "2027-02-01", reason: "timing" });
  });

  it("keeps an earlier follow-up ahead of the customer's month", () => {
    expect(dueBy("2026-12-02", "2027-01-04", null)).toEqual({ on: "2026-12-02", reason: "follow_up" });
  });

  it("brings the month back once: a call logged on or after that day answers it", () => {
    expect(dueBy("2027-03-01", "2027-01-04", "2027-01-04")).toEqual({ on: "2027-03-01", reason: "follow_up" });
    expect(dueBy("2027-03-01", "2027-01-04", "2027-01-03")).toEqual({ on: "2027-01-04", reason: "timing" });
  });
});

describe("covers", () => {
  it("holds only a person's own, and nothing for someone who is not a person", () => {
    expect(covers("ann", "ann")).toBe(true);
    expect(covers("ann", "bo")).toBe(false);
    expect(covers("ann", null)).toBe(false);
    expect(covers(null, null)).toBe(false);
  });

  it("holds everyone's, and those nobody is assigned", () => {
    expect(covers(EVERYONE, "bo")).toBe(true);
    expect(covers(EVERYONE, null)).toBe(true);
  });
});
