import { describe, expect, it } from "vitest";
import { AddCoachInput, MoveCoachInput, UpdateCoachInput, effectiveCoachStage } from "./coaches-shapes";

describe("effectiveCoachStage", () => {
  it("shows a practice with a won referral at First Sale whatever its row says", () => {
    expect(effectiveCoachStage("qualify", 1)).toBe("first_sale");
    expect(effectiveCoachStage("lead", 3)).toBe("first_sale");
  });
  it("leaves a practice with no won referral where it is", () => {
    expect(effectiveCoachStage("proposal", 0)).toBe("proposal");
  });
  it("keeps a lost practice lost, even with a won referral", () => {
    expect(effectiveCoachStage("lost", 2)).toBe("lost");
  });
});

describe("MoveCoachInput", () => {
  const id = "84211c12-625d-4140-bd15-f97e62a947b9";
  it("needs a reason to lose a coach", () => {
    expect(MoveCoachInput.safeParse({ id, stage: "lost" }).success).toBe(false);
    expect(MoveCoachInput.safeParse({ id, stage: "lost", lostReason: "Network exclusivity" }).success).toBe(true);
  });
  it("moves to any other stage without one", () => {
    expect(MoveCoachInput.safeParse({ id, stage: "agreement" }).success).toBe(true);
  });
});

describe("AddCoachInput", () => {
  it("takes a practice with no coach named", () => {
    const parsed = AddCoachInput.parse({ practiceName: "Example Practice", stage: "lead" });
    expect(parsed.coachEmail).toBeNull();
    expect(parsed.coachCount).toBeNull();
  });
  it("refuses a coach name without an email, because a contact needs one", () => {
    expect(AddCoachInput.safeParse({ practiceName: "Example Practice", stage: "qualify", coachName: "A Coach" }).success).toBe(false);
  });
});

describe("UpdateCoachInput", () => {
  const id = "84211c12-625d-4140-bd15-f97e62a947b9";
  it("reads blank form fields as not known", () => {
    const parsed = UpdateCoachInput.parse({ id, coachCount: "", activeClients: "", terms: "", framework: "  " });
    expect(parsed).toMatchObject({ coachCount: null, activeClients: null, terms: null, framework: null, systemBuilt: false });
  });
  it("refuses a practice with no coaches", () => {
    expect(UpdateCoachInput.safeParse({ id, coachCount: "0" }).success).toBe(false);
  });
});
