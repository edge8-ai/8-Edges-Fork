import { describe, expect, it } from "vitest";
import { PROFILE } from "../__fixtures__/profile";
import { addMonths, cadenceContactLine, cadenceOverview, cadenceStepOf, nurtureCadence, positionAtStep, type Cadence, type NurtureFacts } from "./nurture-cadence";

// How a lost opportunity is kept in touch with. The test company's cadence: a
// call after 1 month, an email 3 months later, a call 6 months after that, then
// the last two again, 6 months on. 8 Dec 2026 is a Tuesday.

const CADENCE = PROFILE.cadence as Cadence;
const TODAY = "2026-12-08";
const NONE = new Set<string>();
const HOLIDAYS = new Set(["2026-12-25", "2026-12-28"]);

const LEFT: NurtureFacts = {
  leftOn: "2026-11-08",
  step: 0,
  lastContactOn: null,
  lastReplyOn: null,
  reason: null,
  marketingConsent: "subscribed",
  stoppedAt: null,
  stopReason: null,
  movedTo: null,
};
const next = (facts: Partial<NurtureFacts>, today = TODAY, holidays = NONE) => nurtureCadence(CADENCE, { ...LEFT, ...facts }, today, holidays);
/** After `step` contacts, the last of them that day, and answered. */
const after = (step: number, on: string, more: Partial<NurtureFacts> = {}) => next({ step, lastContactOn: on, lastReplyOn: on, ...more }, on);

describe("nurtureCadence", () => {
  it("starts with the first step, its months after it was lost", () => {
    expect(next({})).toEqual({ stopped: false, number: 1, name: "First call", how: "Call", say: "Ask how the plans are going.", dueOn: "2026-12-08" });
  });

  it("goes on through the steps, each its own months after the last contact", () => {
    expect(after(1, "2026-12-08")).toMatchObject({ number: 2, name: "Ideas by email", how: "Email", say: "Send this season's kitchens.", dueOn: "2027-03-08" });
    expect(after(2, "2027-03-08")).toMatchObject({ number: 3, name: "Second call", how: "Call", dueOn: "2027-09-08" });
  });

  it("repeats from the step the profile names, that wait being the profile's own", () => {
    expect(after(3, "2027-09-08")).toMatchObject({ number: 2, name: "Ideas by email", dueOn: "2028-03-08" });
    expect(after(4, "2028-03-08")).toMatchObject({ number: 3, name: "Second call" });
    expect(after(5, "2028-09-08")).toMatchObject({ number: 2, name: "Ideas by email" });
  });

  it("keeps a repeated step's own months: only the first of a round waits the repeat's", () => {
    const uneven: Cadence = { ...CADENCE, repeatMonths: 2 };
    const at = (step: number, on: string) => nurtureCadence(uneven, { ...LEFT, step, lastContactOn: on, lastReplyOn: on }, on, NONE);
    expect(at(3, "2027-09-08")).toMatchObject({ number: 2, dueOn: "2027-11-08" });
    expect(at(4, "2027-11-08")).toMatchObject({ number: 3, dueOn: "2028-05-08" });
  });

  it("counts from the last contact, so a late one moves the next, and off a weekend", () => {
    expect(after(1, "2026-12-20")).toMatchObject({ number: 2, dueOn: "2027-03-22" });
  });

  it("counts the first step from the day it was lost, whatever was logged before", () => {
    expect(next({ lastContactOn: "2026-11-02" })).toMatchObject({ number: 1, dueOn: "2026-12-08" });
  });

  it("moves a step off a public holiday to the next working day", () => {
    expect(next({ leftOn: "2026-11-25" }, TODAY, HOLIDAYS)).toMatchObject({ dueOn: "2026-12-29" });
  });

  it("calls instead of emailing anyone who has not agreed to marketing email", () => {
    for (const marketingConsent of ["unsubscribed", "pending", null]) {
      expect(after(1, TODAY, { marketingConsent }), String(marketingConsent)).toMatchObject({ how: "Call", say: "Tell them about this season's kitchens." });
    }
  });

  it("uses the reason's own words, the repeats included, and the plain ones for a reason with none", () => {
    expect(next({ reason: "No reply" })).toMatchObject({ say: "Ask if they saw the quote." });
    expect(after(4, TODAY, { reason: "No reply" })).toMatchObject({ number: 3, say: "Ask if they still want to hear from us." });
    expect(next({ reason: "Chose another company" })).toMatchObject({ say: "Ask how the plans are going." });
    expect(next({ reason: "toString" })).toMatchObject({ say: "Ask how the plans are going." });
  });

  it("stops when someone stopped it, in their words", () => {
    expect(next({ stoppedAt: "2026-12-01T02:00:00Z", stopReason: "Moved away" })).toEqual({ stopped: true, why: "Moved away" });
    expect(next({ stoppedAt: "2026-12-01T02:00:00Z" })).toEqual({ stopped: true, why: "Contact stopped" });
  });

  it("stops after so many months with no reply, counted from the last reply or the day it was lost", () => {
    const long = { leftOn: "2025-06-01", step: 5, lastContactOn: "2026-10-01" };
    expect(next(long)).toEqual({ stopped: true, why: "No reply in 18 months" });
    expect(next({ ...long, lastReplyOn: "2025-07-01" })).toMatchObject({ stopped: false });
    expect(next(long, "2026-11-30")).toMatchObject({ stopped: false });
  });
});

describe("a next contact moved by hand", () => {
  it("is due the day it was moved to, the step and its words unchanged", () => {
    expect(next({ movedTo: "2027-02-01" })).toEqual({ stopped: false, number: 1, name: "First call", how: "Call", say: "Ask how the plans are going.", dueOn: "2027-02-01" });
  });

  it("does not bring back someone whose contact has stopped", () => {
    expect(next({ movedTo: "2027-02-01", stoppedAt: "2026-12-01T02:00:00Z", stopReason: "Asked us to stop" })).toEqual({ stopped: true, why: "Asked us to stop" });
  });
});

describe("a step set by hand", () => {
  it("puts someone in the first round at that step's own place", () => {
    expect(positionAtStep(CADENCE, 0, 3)).toBe(2);
    expect(positionAtStep(CADENCE, 2, 1)).toBe(0);
  });

  it("keeps someone past the first round in the round they are in", () => {
    expect(positionAtStep(CADENCE, 3, 3)).toBe(4);
    expect(positionAtStep(CADENCE, 6, 2)).toBe(5);
    for (const position of [3, 4, 5, 6]) for (const step of [2, 3]) expect(cadenceStepOf(CADENCE, positionAtStep(CADENCE, position, step)).number).toBe(step);
  });

  it("starts the cadence again for a step that never comes round twice", () => {
    expect(positionAtStep(CADENCE, 5, 1)).toBe(0);
  });
});

describe("what the cadence says of itself", () => {
  it("names each step and when it comes", () => {
    expect(cadenceOverview(CADENCE).map((s) => `${s.number} ${s.name}, ${s.when}`)).toEqual([
      "1 First call, 1 month after it is lost",
      "2 Ideas by email, 3 months later",
      "3 Second call, 6 months later, then repeat from 2",
    ]);
  });

  it("logs a contact as the step, then done, no answer or emailed", () => {
    expect(cadenceContactLine(CADENCE, 0, "call", true)).toBe("First call: done.");
    expect(cadenceContactLine(CADENCE, 2, "text", false)).toBe("Second call: no answer.");
    expect(cadenceContactLine(CADENCE, 1, "email", true)).toBe("Ideas by email: emailed.");
  });
});

describe("addMonths", () => {
  it("keeps the day, or takes the month's last", () => {
    expect(addMonths("2027-01-31", 1)).toBe("2027-02-28");
    expect(addMonths("2026-12-08", 3)).toBe("2027-03-08");
  });
});
