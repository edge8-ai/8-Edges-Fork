import { describe, expect, it } from "vitest";
import { isLeavingReason, leavingReasonLabel, LEAVING_REASONS } from "./leaving-reason";

// T1.109. Every reason reads as one of two words, whichever code is stored. The
// codes are the ones team_members_termination_reason_check allows.
describe("leavingReasonLabel", () => {
  it.each([
    ["voluntary", "Resigned"],
    ["retirement", "Resigned"],
    ["involuntary", "Terminated"],
    ["end_of_contract", "Terminated"],
    ["redundancy", "Terminated"],
  ])("reads %s as %s", (code, label) => {
    expect(leavingReasonLabel(code)).toBe(label);
  });

  it.each([[null], [""], ["other"], ["toString"]])("says nothing for %s, which does not say who ended it", (code) => {
    expect(leavingReasonLabel(code)).toBeNull();
  });
});

describe("isLeavingReason", () => {
  it("accepts only the two codes a form may write", () => {
    expect(LEAVING_REASONS.every(isLeavingReason)).toBe(true);
    expect(["end_of_contract", "redundancy", "retirement", "other", "Resigned", ""].some(isLeavingReason)).toBe(false);
  });
});
