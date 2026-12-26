import { describe, expect, it } from "vitest";
import { PROFILE } from "../__fixtures__/profile";
import { boardColumns, byHandRefusal, dropOn } from "./by-hand";

// Which moves are made by hand, and what a card dropped on a column does.

const fit = (from: string, to: string) => byHandRefusal(PROFILE, "fit", from, to);

describe("byHandRefusal", () => {
  it("lets a move between two stages the kind climbs go, back or forward", () => {
    for (const [from, to] of [["new", "survey"], ["ordered", "survey"], ["contract", "quoted"], ["survey", "new"], ["quoted", "contract"], ["survey", "ordered"], ["quoted", "waiting"]]) {
      expect(fit(from, to), `${from} to ${to}`).toBeNull();
    }
  });

  it("marks an open one lost, never a won or lost one, and moves nothing out of lost", () => {
    expect(fit("quoted", "lost")).toBeNull();
    expect(fit("ordered", "lost")).toBe("An opportunity at Ordered is not marked lost.");
    expect(fit("fitted", "lost")).toBe("An opportunity at Fitted is not marked lost.");
    expect(fit("lost", "survey")).toBe("A lost opportunity is not moved by hand.");
  });

  it("leaves a move into or out of a stage with its own step to that step", () => {
    expect(fit("ordered", "fitted")).toBe("Moving to Fitted comes with its own step.");
    expect(fit("fitted", "ordered")).toBe("Moving to Ordered comes with its own step.");
  });

  it("refuses a stage the kind never climbs, and says a stage in the kind's words", () => {
    expect(byHandRefusal(PROFILE, "care", "quoted", "waiting")).toBe("Care plan does not go to Waiting for a date.");
    expect(byHandRefusal(PROFILE, "care", "quoted", "contract")).toBeNull();
  });
});

describe("dropOn", () => {
  const drop = (from: string, to: string) => dropOn(PROFILE, "fit", from, to);

  it("does nothing when the card lands where it was", () => {
    expect(drop("survey", "survey")).toEqual({ kind: "stay" });
  });

  it("sends an allowed move, back or forward", () => {
    expect(drop("ordered", "survey")).toEqual({ kind: "move", to: "survey" });
    expect(drop("new", "ordered")).toEqual({ kind: "move", to: "ordered" });
  });

  it("asks for the reason first when it is dropped on lost", () => {
    expect(drop("survey", "lost")).toEqual({ kind: "lost_reason" });
  });

  it("sends the card back with why when the move is not by hand", () => {
    expect(drop("ordered", "fitted")).toEqual({ kind: "refused", error: "Moving to Fitted comes with its own step." });
    expect(drop("ordered", "lost")).toEqual({ kind: "refused", error: "An opportunity at Ordered is not marked lost." });
  });
});

describe("boardColumns", () => {
  it("is the stages every kind climbs, and lost, when no card is anywhere else", () => {
    expect(boardColumns(PROFILE, ["new", "ordered", "lost"])).toEqual(["new", "survey", "quoted", "contract", "ordered", "lost"]);
  });

  it("gives a stage only some kinds reach its column once a card is at it, where the stage falls", () => {
    expect(boardColumns(PROFILE, ["fitted", "waiting"])).toEqual(["new", "survey", "quoted", "waiting", "contract", "ordered", "fitted", "lost"]);
  });
});
