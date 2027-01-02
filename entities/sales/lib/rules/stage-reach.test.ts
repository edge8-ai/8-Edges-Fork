import { describe, expect, it } from "vitest";
import { PROFILE } from "../__fixtures__/profile";
import { lostOn, stageOn, stageReach, type StageMove } from "./stage-reach";

// When an opportunity reached each stage, from crm's stage log. Days are the
// business's, so a move late in the UTC day is the next day.

const CAME_IN = "2026-10-05T02:00:00Z";
const CREATED: StageMove = { stage: "new", at: CAME_IN };
const move = (stage: string, day: string): StageMove => ({ stage, at: `${day}T03:00:00Z` });
const reach = (moves: StageMove[], kind = "fit") => stageReach(PROFILE, kind, CAME_IN, moves);

describe("stageReach", () => {
  it("reaches the first stage the day the opportunity came in", () => {
    expect(reach([CREATED])).toEqual({ new: "2026-10-05" });
  });

  it("reaches each stage on the day it was first moved there", () => {
    expect(reach([CREATED, move("survey", "2026-10-07"), move("quoted", "2026-10-09")])).toEqual({ new: "2026-10-05", survey: "2026-10-07", quoted: "2026-10-09" });
  });

  it("reaches every stage a jump passes over on the day of the jump, but not one that stands apart", () => {
    expect(reach([CREATED, move("contract", "2026-10-12")])).toEqual({ new: "2026-10-05", survey: "2026-10-12", quoted: "2026-10-12", contract: "2026-10-12" });
    expect(reach([CREATED, move("waiting", "2026-10-12")]).waiting).toBe("2026-10-12");
  });

  it("keeps the first day when it was moved back and on again", () => {
    expect(reach([CREATED, move("survey", "2026-10-07"), move("new", "2026-10-08"), move("survey", "2026-10-20")]).survey).toBe("2026-10-07");
  });

  it("reaches nothing by being lost, or by a stage its kind does not climb", () => {
    expect(reach([CREATED, move("lost", "2026-10-08")])).toEqual({ new: "2026-10-05" });
    expect(reach([CREATED, move("fitted", "2026-10-08")], "care")).toEqual({ new: "2026-10-05" });
  });

  it("reads the log in time order whatever order it comes in", () => {
    expect(reach([move("quoted", "2026-10-09"), move("survey", "2026-10-07"), CREATED]).survey).toBe("2026-10-07");
  });

  it("counts a move late in the UTC day on the next day", () => {
    expect(reach([CREATED, { stage: "survey", at: "2026-10-07T17:30:00Z" }]).survey).toBe("2026-10-08");
  });
});

describe("stageOn", () => {
  const moves = [CREATED, move("survey", "2026-10-07"), move("lost", "2026-10-30")];
  const on = (date: string, log: StageMove[] = moves) => stageOn(PROFILE, CAME_IN, log, date);

  it("is nothing before the opportunity came in, then the stage of the last move by that day", () => {
    expect(on("2026-10-04")).toBeNull();
    expect(on("2026-10-06")).toBe("new");
    expect(on("2026-10-07")).toBe("survey");
    expect(on("2026-10-31")).toBe("lost");
  });

  it("is the first stage from the day it came in when the log has nothing yet", () => {
    expect(on("2026-10-05", [])).toBe("new");
  });
});

describe("lostOn", () => {
  it("is the day of the last move to lost, or nothing for one never lost", () => {
    expect(lostOn(PROFILE, [CREATED, move("lost", "2026-10-10"), move("new", "2026-10-12"), move("lost", "2026-11-02")])).toBe("2026-11-02");
    expect(lostOn(PROFILE, [CREATED])).toBeNull();
  });
});
