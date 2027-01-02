import { describe, expect, it } from "vitest";
import { changedSharply, settingLines, settingsProblem, stateCounts, stateCountsText } from "./rules";

// Invented settings.
const arrears = {
  policy_day: 6, soon_day: 2, second_after_days: 11, third_after_days: 9, task_summary: "Late rent%", first_step: "First%", second_step: "Second%", third_step: "Court%",
};

describe("settingsProblem", () => {
  it("passes a rule that has what it needs, with or without the extras", () => {
    expect(settingsProblem("arrears", arrears)).toBeNull();
    expect(settingsProblem("arrears", { ...arrears, currency: "EUR", legal_sections: [null, "section 4"], words: { first_notice: { label: "Reminder" } } })).toBeNull();
    expect(settingsProblem("dispute", { task_summary: "Dispute%" })).toBeNull();
  });

  it("names a missing day, which would otherwise make the rule silently never fire", () => {
    const { policy_day: _gone, ...without } = arrears;
    expect(settingsProblem("arrears", without)).toContain("policy_day");
    expect(settingsProblem("arrears", { ...arrears, soon_day: "2" })).toContain("soon_day");
    expect(settingsProblem("inspection_report", { policy_day: 8, soon_day: 6, window_days: 45, inspection_kind: "routine", states: ["cancelled"] })).toContain("states.0");
  });
});

describe("settingLines", () => {
  it("names every setting, says where it comes from, and reads a pattern without its wildcard", () => {
    expect(settingLines({ policy_day: 6, legal_section: "section 4", task_summary: "Late rent%", pause_task_contains: ["plan", "hold"] })).toEqual([
      { key: "policy_day", label: "Must do from day", kind: "policy", value: "6" },
      { key: "legal_section", label: "Legal section", kind: "law", value: "section 4" },
      { key: "task_summary", label: "Task it reads", kind: "checklist", value: "Late rent…" },
      { key: "pause_task_contains", label: "Paused by an open task naming", kind: "policy", value: "plan, hold" },
    ]);
  });

  it("shows one it does not know under its own key, and the steps an agency has worded", () => {
    expect(settingLines({ something_new: true, legal_sections: [null, "section 4"], words: { first_notice: { label: "Reminder" } } }).map((l) => [l.label, l.kind, l.value])).toEqual([
      ["something_new", "default", "true"],
      ["Legal sections, by step", "law", "none, section 4"],
      ["Steps in the agency's own words", "policy", "first notice"],
    ]);
  });
});

describe("a rule's count", () => {
  it("adds up by state, and leaves out one it does not know", () => {
    const c = stateCounts([{ state: "due", n: 7 }, { state: "due", n: 5 }, { state: "waiting", n: 2 }, { state: "other", n: 9 }]);
    expect(c).toEqual({ due: 12, soon: 0, waiting: 2, paused: 0 });
    expect(stateCountsText(c)).toBe("12 due · 0 coming up · 2 waiting");
    expect(stateCountsText({ ...c, waiting: 0, paused: 1 })).toBe("12 due · 0 coming up · 1 paused");
  });

  it("has changed sharply when it falls to none after a day with some, or more than doubles", () => {
    expect([changedSharply(null, 0), changedSharply(0, 30)]).toEqual([false, false]);
    expect([changedSharply(40, 0), changedSharply(2, 5)]).toEqual([true, true]);
    expect([changedSharply(10, 20), changedSharply(40, 50)]).toEqual([false, false]);
  });
});
