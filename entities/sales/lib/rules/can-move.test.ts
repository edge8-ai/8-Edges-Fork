import { describe, expect, it } from "vitest";
import { PROFILE, profileWith } from "../__fixtures__/profile";
import { canMove, type OpportunityFacts } from "./can-move";

// Whether an opportunity may move to a stage. A stage asks only for what a
// later step needs; the rest are reminders, told apart from the blocks. A
// requirement at a stage holds at every stage after it, so jumping ahead still
// needs the earlier stage's data. Lost asks only for its reason, from the list.

const NEW: OpportunityFacts = {
  stage: "new",
  kind: "fit",
  source: "Phone",
  referrer: null,
  nextFollowUpOn: "2026-11-24",
  timingMonth: null,
  contacts: [
    { name: "Ann Example", hasEmail: true },
    { name: "Bo Example", hasEmail: true },
  ],
  fields: {},
  lostReason: null,
};
const QUOTED: OpportunityFacts = { ...NEW, stage: "quoted", fields: { quote: 640_000 } };

const texts = (missing: readonly { text: string }[]) => missing.map((m) => m.text);

describe("canMove", () => {
  it("lets a new one with its source go on", () => {
    expect(canMove(NEW, "survey", PROFILE)).toEqual({ allowed: true, blocks: [], reminders: [] });
  });

  it("blocks a referral that has no referrer, and lets any other source go without one", () => {
    const referral = { ...NEW, source: "Referral" };
    const check = canMove(referral, "survey", PROFILE);
    expect(check.allowed).toBe(false);
    expect(texts(check.blocks)).toEqual(["Add who referred them."]);
    expect(canMove({ ...referral, referrer: "Cy Example" }, "survey", PROFILE).allowed).toBe(true);
    expect(canMove({ ...NEW, source: "Website" }, "survey", PROFILE).allowed).toBe(true);
  });

  it("does not ask for a later stage's data", () => {
    expect(canMove(NEW, "survey", PROFILE).blocks).toEqual([]);
  });

  it("asks for the target stage's data", () => {
    const surveyed = { ...NEW, stage: "survey" };
    expect(texts(canMove(surveyed, "quoted", PROFILE).blocks)).toEqual(["Add the quote."]);
    expect(canMove({ ...surveyed, fields: { quote: 640_000 } }, "quoted", PROFILE).allowed).toBe(true);
  });

  it("still asks for an earlier stage's data when jumping ahead", () => {
    const check = canMove(NEW, "contract", PROFILE);
    expect(check.allowed).toBe(false);
    expect(texts(check.blocks)).toEqual(["Add the quote."]);
    expect(texts(canMove({ ...NEW, source: " " }, "ordered", PROFILE).blocks)).toContain("Add the source.");
  });

  it("names each contact still missing an email", () => {
    const contacts = [
      { name: "Ann Example", hasEmail: true },
      { name: "Bo Example", hasEmail: false },
    ];
    expect(texts(canMove({ ...QUOTED, contacts }, "contract", PROFILE).blocks)).toEqual(["Add an email for Bo Example."]);
    expect(texts(canMove({ ...QUOTED, contacts: [] }, "contract", PROFILE).blocks)).toEqual(["Add a contact with an email."]);
  });

  it("needs a field of the company's own ticked, not merely there", () => {
    const sent = { ...QUOTED, stage: "contract" };
    const refused = ["Everyone signs first, or upload the signed contract."];
    expect(texts(canMove(sent, "ordered", PROFILE).blocks)).toEqual(refused);
    expect(texts(canMove({ ...sent, fields: { quote: 640_000, signed: false } }, "ordered", PROFILE).blocks)).toEqual(refused);
    expect(canMove({ ...sent, fields: { quote: 640_000, signed: true } }, "ordered", PROFILE).allowed).toBe(true);
  });

  it("takes an amount of 0 as an amount, and blank words as nothing", () => {
    expect(canMove({ ...NEW, fields: { quote: 0 } }, "quoted", PROFILE).allowed).toBe(true);
    expect(canMove({ ...NEW, fields: { quote: "  " } }, "quoted", PROFILE).allowed).toBe(false);
  });

  it("keeps a reminder apart from the blocks: the move goes ahead and the person is told", () => {
    const check = canMove({ ...NEW, nextFollowUpOn: null }, "survey", PROFILE);
    expect(check.allowed).toBe(true);
    expect(check.blocks).toEqual([]);
    expect(texts(check.reminders)).toEqual(["Set the next follow-up date."]);
  });

  it("needs a reason from the list to mark an opportunity lost", () => {
    expect(texts(canMove(NEW, "lost", PROFILE).blocks)).toEqual(["Pick a reason from the list."]);
    expect(canMove({ ...NEW, lostReason: "Too busy" }, "lost", PROFILE).allowed).toBe(false);
    expect(canMove({ ...NEW, lostReason: "No reply" }, "lost", PROFILE).allowed).toBe(true);
  });

  it("takes each kind's own reasons for that kind", () => {
    const care = { ...NEW, kind: "care" };
    expect(canMove({ ...care, lostReason: "Kept their old plan" }, "lost", PROFILE).allowed).toBe(true);
    expect(texts(canMove({ ...care, lostReason: "Only wanted a price" }, "lost", PROFILE).blocks)).toEqual(["Pick a reason from the list."]);
    expect(canMove({ ...NEW, lostReason: "Only wanted a price" }, "lost", PROFILE).allowed).toBe(true);
    expect(canMove({ ...NEW, lostReason: "Kept their old plan" }, "lost", PROFILE).allowed).toBe(false);
  });

  it("lets an opportunity be lost at any stage without the other stages' data", () => {
    const bare = { ...NEW, stage: "survey", source: "", nextFollowUpOn: null, lostReason: "Chose another company" };
    expect(canMove(bare, "lost", PROFILE)).toEqual({ allowed: true, blocks: [], reminders: [] });
  });

  it("follows the profile it is given, not its own rules", () => {
    const noDate = { ...NEW, nextFollowUpOn: null };
    const strict = profileWith({ requirements: [{ at: "survey", need: "next_follow_up", level: "block" }] });
    expect(texts(canMove(noDate, "survey", strict).blocks)).toEqual(["Set the next follow-up date."]);
    expect(canMove(noDate, "survey", profileWith({ requirements: [] }))).toEqual({ allowed: true, blocks: [], reminders: [] });
  });
});

describe("canMove to a stage that stands apart", () => {
  it("needs what the stage waits on, and the earlier stages' data", () => {
    expect(texts(canMove(QUOTED, "waiting", PROFILE).blocks)).toEqual(["Pick the month they want."]);
    expect(canMove({ ...QUOTED, timingMonth: "2027-03-01" }, "waiting", PROFILE)).toEqual({ allowed: true, blocks: [], reminders: [] });
    expect(texts(canMove({ ...NEW, timingMonth: "2027-03-01" }, "waiting", PROFILE).blocks)).toEqual(["Add the quote."]);
  });

  it("does not ask for it at the stages after", () => {
    expect(canMove(QUOTED, "contract", PROFILE)).toEqual({ allowed: true, blocks: [], reminders: [] });
    expect(canMove({ ...QUOTED, stage: "waiting" }, "contract", PROFILE).allowed).toBe(true);
  });
});

describe("canMove and a stage another kind climbs", () => {
  it("asks nothing of a kind that never reaches the stage", () => {
    const profile = profileWith({
      stages: [
        { key: "new", name: "New", outcome: "open" },
        { key: "drawn", name: "Drawn", outcome: "open" },
        { key: "won", name: "Won", outcome: "won" },
        { key: "lost", name: "Lost", outcome: "lost" },
      ],
      kinds: [
        { key: "fit", label: "Fitting", rep: { label: "Designer", noun: "designer" }, climbs: ["new", "drawn", "won"] },
        { key: "care", label: "Care plan", rep: { label: "Account manager", noun: "account manager" }, climbs: ["new", "won"] },
      ],
      requirements: [{ at: "drawn", need: "field:drawings", level: "block" }],
      followUpWorkdays: { new: 1 },
      nextSteps: { new: "Call" },
    });
    expect(texts(canMove(NEW, "won", profile).blocks)).toEqual(["Attach the drawings."]);
    expect(canMove({ ...NEW, kind: "care" }, "won", profile).allowed).toBe(true);
  });

  it("refuses a kind a stage it never climbs, whatever the opportunity holds", () => {
    const care = { ...QUOTED, kind: "care", timingMonth: "2027-03-01", fields: { quote: 1, signed: true } };
    expect(texts(canMove(care, "waiting", PROFILE).blocks)).toEqual(["Care plan does not go to Waiting for a date."]);
    expect(canMove(care, "fitted", PROFILE).allowed).toBe(false);
  });
});
