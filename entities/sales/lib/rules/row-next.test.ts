import { describe, expect, it } from "vitest";
import { PROFILE, PROFILE_DOCUMENT, profileWith } from "../__fixtures__/profile";
import { isLate, nextStepOf, type StepFacts } from "./row-next";

// The one step every screen shows. 20 Nov 2026 is a Friday.

const NONE = new Set<string>();
const TODAY = "2026-11-20";
const facts = (over: Partial<StepFacts> = {}): StepFacts => ({
  kind: "fit",
  stage: "quoted",
  stageEnteredAt: "2026-11-10T03:00:00Z",
  nextStep: null,
  nextFollowUpOn: "2026-11-24",
  timingMonth: null,
  lastActivityOn: "2026-11-18",
  fields: {},
  lostReason: null,
  nurture: { step: 0, lastReplyOn: null, marketingConsent: null, stoppedAt: null, stopReason: null },
  ...over,
});
const step = (over: Partial<StepFacts> = {}, profile = PROFILE, today = TODAY) => nextStepOf(facts(over), profile, today, NONE);

describe("nextStepOf, while it is open", () => {
  it("is what was saved on it, due on its follow-up date", () => {
    expect(step({ nextStep: "Send the tap options" })).toEqual({ text: "Send the tap options", due: "2026-11-24" });
  });

  it("is the profile's step for the stage when nothing was saved, or the stage's name when it has none", () => {
    expect(step().text).toBe("Ask what they thought of the quote");
    expect(step({ stage: "waiting" }).text).toBe("Waiting for a date");
    expect(step({ kind: "care", stage: "contract" }, profileWith({ nextSteps: { new: "Make the first call" } })).text).toBe("Plan sent");
  });

  it("is new at the first stage until someone has been in touch", () => {
    expect(step({ stage: "new", lastActivityOn: null })).toEqual({ text: "Make the first call", due: "2026-11-24", isNew: true });
    expect(step({ stage: "new" })).toEqual({ text: "Make the first call", due: "2026-11-24" });
  });

  it("asks whether they are ready once the month they chose has come, at the stage that waits for it", () => {
    const waiting = { stage: "waiting", nextFollowUpOn: "2027-03-01", timingMonth: "2026-11-01", lastActivityOn: "2026-10-01" };
    expect(step(waiting)).toEqual({ text: "Confirm they are ready", due: "2026-11-02", confirm: true });
    // Anywhere else the month only brings it back.
    expect(step({ ...waiting, stage: "quoted" })).toEqual({ text: "Ask what they thought of the quote", due: "2026-11-02" });
    // A call since that day answered it.
    expect(step({ ...waiting, lastActivityOn: "2026-11-03" }).due).toBe("2027-03-01");
  });
});

describe("nextStepOf, once it is won", () => {
  const profile = profileWith({
    stages: PROFILE_DOCUMENT.stages.map((s) => (s.key === "ordered" ? { ...s, dueField: "delivery" } : s)),
    fields: [...PROFILE_DOCUMENT.fields, { key: "delivery", label: "Delivery", type: "date", missing: "Add the delivery date." }],
    nextSteps: { ...PROFILE_DOCUMENT.nextSteps, reaching: { ordered: "Take the delivery" } },
  });

  it("asks nothing, whatever follow-up was left on it", () => {
    expect(step({ stage: "ordered" })).toEqual({ text: "Ordered", due: null });
  });

  it("is due on the date its stage waits on, which nobody here can move", () => {
    expect(step({ stage: "ordered", fields: { delivery: "2026-12-04" } }, profile)).toEqual({ text: "Take the delivery", due: "2026-12-04", hard: true });
    expect(step({ stage: "ordered", fields: { delivery: null } }, profile)).toEqual({ text: "Take the delivery", due: null });
  });
});

describe("nextStepOf, once it is lost", () => {
  const lost = { stage: "lost", stageEnteredAt: "2026-11-02T03:00:00Z", nextFollowUpOn: null, lastActivityOn: null };

  it("is the cadence's next contact, by the reason it was lost", () => {
    expect(step(lost)).toEqual({ text: "Call: Ask how the plans are going.", due: "2026-12-02", how: "Call" });
    expect(step({ ...lost, lostReason: "No reply" }).text).toBe("Call: Ask if they saw the quote.");
  });

  it("emails only someone who agreed to marketing email", () => {
    const second = { ...lost, nurture: { step: 1, lastReplyOn: null, marketingConsent: "subscribed", stoppedAt: null, stopReason: null } };
    expect(step(second)).toMatchObject({ text: "Email: Send this season's kitchens.", how: "Email" });
    expect(step({ ...second, nurture: { ...second.nurture, marketingConsent: "never_asked" } })).toMatchObject({ text: "Call: Tell them about this season's kitchens.", how: "Call" });
  });

  it("is due on the day its next contact was moved to by hand", () => {
    expect(step({ ...lost, nextFollowUpOn: "2027-02-01" }).due).toBe("2027-02-01");
  });

  it("asks nothing once contact has stopped, or where the company keeps no cadence", () => {
    const stopped = { step: 1, lastReplyOn: null, marketingConsent: null, stoppedAt: "2026-11-10T03:00:00Z", stopReason: "Moved away" };
    expect(step({ ...lost, nurture: stopped })).toEqual({ text: "Contact stopped: Moved away", due: null });
    expect(step(lost, profileWith({ cadence: undefined }))).toEqual({ text: "Not now", due: null });
  });
});

describe("isLate", () => {
  it("is a step due before today, and never a lost one's next contact", () => {
    expect(isLate({ stage: "quoted", step: { text: "", due: "2026-11-19" } }, PROFILE, TODAY)).toBe(true);
    expect(isLate({ stage: "quoted", step: { text: "", due: TODAY } }, PROFILE, TODAY)).toBe(false);
    expect(isLate({ stage: "ordered", step: { text: "", due: "2026-11-19", hard: true } }, PROFILE, TODAY)).toBe(true);
    expect(isLate({ stage: "lost", step: { text: "", due: "2026-11-19" } }, PROFILE, TODAY)).toBe(false);
    expect(isLate({ stage: "quoted", step: { text: "", due: null } }, PROFILE, TODAY)).toBe(false);
  });
});
