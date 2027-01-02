import { describe, expect, it } from "vitest";
import { PROFILE, PROFILE_DOCUMENT, profileWith } from "../__fixtures__/profile";
import { stalled, type StalledFacts } from "./stalled";

// Whether an opportunity has gone quiet: nothing logged at its stage for more
// than that stage's days, counted from the later of reaching the stage and the
// last call, email or note there. The test company's days: New 2, Survey 7,
// Quoted 10, Contract sent 5. 20 Nov 2026 is a Friday.

const TODAY = "2026-11-20";
const morning = (date: string) => `${date}T01:00:00Z`;

function opportunity(stage: string, reachedOn: string, lastLoggedOn: string | null = null): StalledFacts {
  return { stage, stageEnteredAt: morning(reachedOn), lastActivityAt: lastLoggedOn ? morning(lastLoggedOn) : null };
}

describe("stalled", () => {
  it("flags one with nothing logged for a day more than its stage's days, and not at exactly its days", () => {
    expect(stalled(opportunity("new", "2026-11-17"), PROFILE, TODAY)).toEqual({ stalled: true, days: 3 });
    expect(stalled(opportunity("new", "2026-11-18"), PROFILE, TODAY)).toEqual({ stalled: false, days: 2 });
  });

  it("counts from the last call, email or note at the stage, so logging one clears the flag", () => {
    expect(stalled(opportunity("survey", "2026-11-02", "2026-11-12"), PROFILE, TODAY)).toEqual({ stalled: true, days: 8 });
    expect(stalled(opportunity("survey", "2026-11-02", "2026-11-20"), PROFILE, TODAY)).toEqual({ stalled: false, days: 0 });
  });

  it("ignores what was logged before it reached its stage: the clock starts at the move", () => {
    expect(stalled(opportunity("contract", "2026-11-12", "2026-11-10"), PROFILE, TODAY)).toEqual({ stalled: true, days: 8 });
  });

  it("is not hidden by a far-off follow-up date", () => {
    const quiet = { ...opportunity("contract", "2026-11-13"), nextFollowUpOn: "2027-02-01" };
    expect(stalled(quiet, PROFILE, TODAY)).toEqual({ stalled: true, days: 7 });
  });

  it("never flags a won or lost one, nor a stage with no days, however long ago", () => {
    for (const stage of ["ordered", "lost", "waiting"]) expect(stalled(opportunity(stage, "2026-01-05"), PROFILE, TODAY).stalled, stage).toBe(false);
    const wonStalls = profileWith({ stages: PROFILE_DOCUMENT.stages.map((s) => (s.key === "ordered" ? { ...s, stallsAfterDays: 1 } : s)) });
    expect(stalled(opportunity("ordered", "2026-01-05"), wonStalls, TODAY).stalled).toBe(false);
  });

  it("follows the days it is given", () => {
    const slower = profileWith({ stages: PROFILE_DOCUMENT.stages.map((s) => (s.key === "new" ? { ...s, stallsAfterDays: 4 } : s)) });
    expect(stalled(opportunity("new", "2026-11-17"), slower, TODAY)).toEqual({ stalled: false, days: 3 });
  });

  it("counts the business's days: a call late in the UTC day was made the next day", () => {
    const called = { stage: "new", stageEnteredAt: morning("2026-11-10"), lastActivityAt: "2026-11-19T17:30:00Z" };
    expect(stalled(called, PROFILE, TODAY)).toEqual({ stalled: false, days: 0 });
  });
});
