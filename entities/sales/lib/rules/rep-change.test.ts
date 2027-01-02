import { describe, expect, it } from "vitest";
import { PROFILE } from "../__fixtures__/profile";
import { kindOf } from "../profile";
import { checkRepPick, repChangeNote } from "./rep-change";

const FIT = kindOf(PROFILE, "fit");
const CARE = kindOf(PROFILE, "care");
const ROTA = ["ann", "bo"];

describe("checkRepPick", () => {
  it("refuses someone who is not on the kind's rota, in the kind's word", () => {
    expect(checkRepPick({ to: "cy", current: "ann" }, ROTA, FIT)).toEqual({ ok: false, error: "Pick someone on the designer rota." });
    expect(checkRepPick({ to: "cy", current: null }, [], CARE)).toEqual({ ok: false, error: "Pick someone on the account manager rota." });
  });

  it("takes someone on the rota, and says whether it is a change", () => {
    expect(checkRepPick({ to: "bo", current: "ann" }, ROTA, FIT)).toEqual({ ok: true, changed: true });
    expect(checkRepPick({ to: "bo", current: null }, ROTA, FIT)).toEqual({ ok: true, changed: true });
    expect(checkRepPick({ to: "ann", current: "ann" }, ROTA, FIT)).toEqual({ ok: true, changed: false });
  });
});

describe("repChangeNote", () => {
  it("says set where nobody had it, and who had it and has it now after", () => {
    expect(repChangeNote(FIT, null, "Ann Example")).toBe("Designer set: Ann Example");
    expect(repChangeNote(CARE, "Ann Example", "Bo Example")).toBe("Account manager changed: Ann Example → Bo Example");
  });
});
