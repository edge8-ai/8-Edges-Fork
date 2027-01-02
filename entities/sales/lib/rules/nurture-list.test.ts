import { describe, expect, it } from "vitest";
import { PROFILE, profileWith } from "../__fixtures__/profile";
import type { NextStep } from "./next-step";
import { everyonesConsent, lostMonths, lostSteps, nurtureList, nurtureReasons, nurtureStepPlan, type NurtureChoice, type NurtureState } from "./nurture-list";

// Keeping in touch with lost opportunities. Friday 20 November 2026 is today;
// the cadence has three steps, and repeats from the second.

const TODAY = "2026-11-20";
const NOW = "2026-11-20T02:00:00.000Z";
const CADENCE = PROFILE.cadence!;

const step = (over: Partial<NextStep> = {}): NextStep => ({ text: "Call: Ask how the plans are going.", due: TODAY, how: "Call", ...over });
const row = (id: string, lostReason: string | null, over: Partial<NextStep> = {}) => ({ id, lostReason, step: step(over) });
const ids = (rows: readonly { id: string }[]) => rows.map((r) => r.id);

describe("nurtureList", () => {
  const rows = [
    row("later", "Only wanted a price", { due: "2027-01-08" }),
    row("stopped", "No reply", { due: null, how: undefined, text: "Contact stopped: Asked us to stop" }),
    row("late", "No reply", { due: "2026-11-02" }),
    row("soon", "No reply", { due: "2026-11-23" }),
  ];

  it("runs by next contact, and sets those contact has stopped with apart", () => {
    const { active, stopped } = nurtureList(rows, null);
    expect(ids(active)).toEqual(["late", "soon", "later"]);
    expect(ids(stopped)).toEqual(["stopped"]);
  });

  it("keeps only those lost for the reason chosen", () => {
    const { active, stopped } = nurtureList(rows, "No reply");
    expect(ids(active)).toEqual(["late", "soon"]);
    expect(ids(stopped)).toEqual(["stopped"]);
    expect(nurtureList(rows, "Chose another company").active).toEqual([]);
  });

  it("puts a contact with no date last", () => {
    expect(ids(nurtureList([row("none", null, { due: null }), row("dated", null, { due: "2027-02-01" })], null).active)).toEqual(["dated", "none"]);
  });
});

describe("nurtureReasons", () => {
  it("offers the reasons in the profile now, then any older one a row was lost for", () => {
    const rows = [{ lostReason: "No reply" }, { lostReason: "Price too high" }, { lostReason: null }, { lostReason: "Price too high" }];
    expect(nurtureReasons(["Only wanted a price", "No reply"], rows)).toEqual(["Only wanted a price", "No reply", "Price too high"]);
  });
});

describe("everyonesConsent", () => {
  it("is subscribed only when every person on record agreed to marketing email", () => {
    expect(everyonesConsent(["subscribed"])).toBe("subscribed");
    expect(everyonesConsent(["subscribed", "subscribed"])).toBe("subscribed");
    expect(everyonesConsent(["subscribed", "never_asked"])).toBe("never_asked");
    expect(everyonesConsent(["unsubscribed"])).toBe("unsubscribed");
  });

  it("is nothing with nobody on record, which the cadence reads as not agreed", () => {
    expect(everyonesConsent([])).toBeNull();
  });
});

describe("nurtureStepPlan", () => {
  const lost: NurtureState = { stage: "lost", kind: "fit", step: 1, stoppedAt: null, consent: "subscribed" };
  const plan = (choice: NurtureChoice, over: Partial<NurtureState> = {}, profile = PROFILE) => nurtureStepPlan({ ...lost, ...over }, choice, profile, TODAY, NOW);

  it("logs a contact as what was made, and counts the step", () => {
    expect(plan({ kind: "contacted", how: "call", reached: true })).toEqual({
      line: { kind: "call", outcome: "reached" },
      again: false,
      when: null,
      nurture: { step: 2, stoppedAt: null, stopReason: null },
    });
    expect(plan({ kind: "contacted", how: "text", reached: false }, { step: 0 })).toMatchObject({ line: { kind: "text", outcome: "no_answer" }, nurture: { step: 1 } });
  });

  it("logs an email with no outcome: sending is not a reply", () => {
    expect(plan({ kind: "contacted", how: "email", reached: true })).toMatchObject({ line: { kind: "email", outcome: null } });
  });

  it("refuses an email to someone who has not agreed to marketing email", () => {
    for (const consent of [null, "never_asked", "unsubscribed"]) {
      expect(plan({ kind: "contacted", how: "email", reached: true }, { consent })).toEqual({ refused: "They have not agreed to marketing email, so this contact is a call or a text." });
    }
    expect(plan({ kind: "contacted", how: "call", reached: true }, { consent: null })).not.toHaveProperty("refused");
  });

  it("stops contact for one of the profile's reasons, and only those", () => {
    expect(plan({ kind: "stopped", reason: " Asked us to stop " })).toEqual({
      line: { kind: "note", outcome: null },
      again: false,
      when: null,
      nurture: { step: 1, stoppedAt: NOW, stopReason: "Asked us to stop" },
    });
    expect(plan({ kind: "stopped", reason: "Bored" })).toEqual({ refused: "Pick why contact stops from the list." });
  });

  it("takes no step but interested again once contact has stopped", () => {
    const stopped = { stoppedAt: "2026-11-01T02:00:00Z" };
    const refused = { refused: "Contact with them has stopped." };
    expect(plan({ kind: "contacted", how: "call", reached: true }, stopped)).toEqual(refused);
    expect(plan({ kind: "stopped", reason: "Asked us to stop" }, stopped)).toEqual(refused);
    expect(plan({ kind: "moved", month: "2027-02-01" }, stopped)).toEqual(refused);
    expect(plan({ kind: "step", number: 3 }, stopped)).toEqual(refused);
    expect(plan({ kind: "again", how: null }, { ...stopped, consent: null })).toMatchObject({ again: true, line: { kind: "note", outcome: null } });
  });

  it("sends someone interested again back to the start, a follow-up due today and the cadence cleared", () => {
    expect(plan({ kind: "again", how: "call" })).toEqual({
      line: { kind: "call", outcome: "reached" },
      again: true,
      when: { on: TODAY },
      nurture: { step: 0, stoppedAt: null, stopReason: null },
    });
  });

  it("moves the next contact to a month's first day, this month's included", () => {
    expect(plan({ kind: "moved", month: "2027-02-01" })).toEqual({ line: { kind: "note", outcome: null }, again: false, when: { on: "2027-02-01" }, nurture: null });
    expect(plan({ kind: "moved", month: "2026-11-01" })).toMatchObject({ when: { on: "2026-11-01" } });
  });

  it("moves it to no month that has gone, nor to a day that is not a month's first", () => {
    expect(plan({ kind: "moved", month: "2026-10-01" })).toEqual({ refused: "Pick this month or a later one." });
    for (const month of ["2027-02-14", "2027-13-01", "soon"]) expect(plan({ kind: "moved", month })).toEqual({ refused: "Pick a month." });
  });

  it("sets the step by hand: the contacts counted move to its place, and the next contact stays", () => {
    expect(plan({ kind: "step", number: 3 })).toEqual({ line: { kind: "note", outcome: null }, again: false, when: null, nurture: { step: 2, stoppedAt: null, stopReason: null } });
    // Past the first round, the round they are in stays: 5 contacts counted is step 2 of the third round.
    expect(plan({ kind: "step", number: 3 }, { step: 5 })).toMatchObject({ nurture: { step: 6 } });
  });

  it("sets no step the cadence does not have, nor the one it is at", () => {
    for (const number of [0, 4, 1.5]) expect(plan({ kind: "step", number })).toEqual({ refused: "Pick one of the 3 steps." });
    expect(plan({ kind: "step", number: 2 })).toEqual({ refused: "It is at Ideas by email already." });
  });

  it("takes no step on one that is not lost, or where the company keeps no cadence", () => {
    expect(plan({ kind: "again", how: "call" }, { stage: "quoted" })).toEqual({ refused: "It is at Quoted, so it is not lost." });
    expect(plan({ kind: "again", how: "call" }, {}, profileWith({ cadence: undefined }))).toEqual({ refused: "Lost ones are not kept in touch with here." });
  });
});

describe("lostMonths", () => {
  it("shows this month and the next four, a late contact in this one", () => {
    const months = lostMonths([row("late", null, { due: "2026-10-01" }), row("jan", null, { due: "2027-01-08" }), row("soon", null, { due: "2026-11-23" })], TODAY);
    expect(months.map((m) => [m.month, ids(m.rows)])).toEqual([
      ["2026-11-01", ["late", "soon"]],
      ["2026-12-01", []],
      ["2027-01-01", ["jan"]],
      ["2027-02-01", []],
      ["2027-03-01", []],
    ]);
  });

  it("keeps the order it is given in each month, and adds a later month that holds someone", () => {
    const months = lostMonths([row("b", null, { due: TODAY }), row("a", null, { due: "2026-11-02" }), row("far", null, { due: "2027-09-14" })], TODAY);
    expect(ids(months[0].rows)).toEqual(["b", "a"]);
    expect(months.map((m) => m.month)).toEqual(["2026-11-01", "2026-12-01", "2027-01-01", "2027-02-01", "2027-03-01", "2027-09-01"]);
  });

  it("leaves out one with no date", () => {
    expect(lostMonths([row("none", null, { due: null })], TODAY).flatMap((m) => m.rows)).toEqual([]);
  });
});

describe("lostSteps", () => {
  it("has a column for each step, each row at its next one, and leaves out those contact has stopped with", () => {
    const steps = lostSteps(CADENCE, [{ id: "a", at: 2 }, { id: "b", at: 1 }, { id: "c", at: 2 }, { id: "stopped", at: null }]);
    expect(steps.map((s) => [s.number, ids(s.rows)])).toEqual([
      [1, ["b"]],
      [2, ["a", "c"]],
      [3, []],
    ]);
  });
});
