import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { PROFILE, PROFILE_DOCUMENT } from "./__fixtures__/profile";
import { columnLabel, CRM_LOST_REASONS, firstStage, isOpenStage, isWonStage, kindOf, lostReasonsFor, lostStage, parseProfile, referralSources, stageLabel, stageOf } from "./profile";

// A company's way of selling, as data. The document is checked once, whole, so
// a rule may look a stage, kind or field up without asking whether it exists.

const problems = (changes: Record<string, unknown>) => {
  const result = parseProfile({ ...PROFILE_DOCUMENT, ...changes });
  return result.ok ? [] : result.problems;
};
const stagesWith = (key: string, change: Record<string, unknown>) => PROFILE_DOCUMENT.stages.map((s) => (s.key === key ? { ...s, ...change } : s));
const kindsWith = (key: string, change: Record<string, unknown>) => PROFILE_DOCUMENT.kinds.map((k) => (k.key === key ? { ...k, ...change } : k));

describe("parseProfile", () => {
  it("takes a whole document, and fills in what may be left out", () => {
    expect(problems({})).toEqual([]);
    const small = parseProfile({
      pipeline: "small",
      subject: { one: "job", many: "jobs" },
      stages: [
        { key: "new", name: "New", outcome: "open" },
        { key: "won", name: "Won", outcome: "won" },
        { key: "lost", name: "Lost", outcome: "lost" },
      ],
      kinds: [{ key: "job", label: "Job", rep: { label: "Owner", noun: "owner" }, climbs: ["new", "won"] }],
      sources: [{ name: "Phone" }],
      lostReasons: [{ name: "No reply" }],
      followUpWorkdays: { new: 1 },
      nextSteps: { new: "Call" },
    });
    expect(small).toMatchObject({ ok: true, profile: { fields: [], requirements: [], lostReasons: [{ crm: "other" }], stages: [{ standsApart: false, mustWhenDue: false, movedByHand: true }, {}, {}] } });
  });

  it("says what is wrong with a value, and where", () => {
    expect(problems({ stages: stagesWith("new", { key: "New stage" }) }).join()).toContain("stages.0.key");
    expect(problems({ requirements: [{ at: "survey", need: "a_deposit", level: "block" }] }).join()).toContain("requirements.0.need");
    expect(parseProfile(null)).toMatchObject({ ok: false });
  });

  it("refuses a name that is there twice", () => {
    expect(problems({ sources: [{ name: "Phone" }, { name: "Phone" }] })).toEqual(['The source "Phone" is there twice.']);
  });

  it("needs an open first stage, a won one, and one lost one", () => {
    expect(problems({ stages: stagesWith("new", { outcome: "won" }) })).toContain("The first stage must be an open one: it is where a new opportunity starts.");
    expect(problems({ stages: stagesWith("ordered", { outcome: "lost" }) })).toContain("There must be one lost stage, and there are 2.");
    expect(problems({ stages: PROFILE_DOCUMENT.stages.map((s) => (s.outcome === "won" ? { ...s, outcome: "open" } : s)) })).toContain("No stage is won.");
  });

  it("holds each kind to climbing the stages there are, in their order, from the first to a won one", () => {
    const climbs = (list: string[]) => problems({ kinds: kindsWith("care", { climbs: list }) }).join(" ");
    expect(climbs(["new", "visit", "ordered"])).toContain('names the stage "visit"');
    expect(climbs(["new", "quoted", "survey", "ordered"])).toContain("in another order");
    expect(climbs(["survey", "ordered"])).toContain('must start at the first stage, "new"');
    expect(climbs(["new", "survey"])).toContain("never reaches a won stage");
    expect(climbs(["new", "ordered", "lost"])).toContain("climbs the lost stage");
  });

  it("refuses a rule about a stage, kind or field that is not there", () => {
    expect(problems({ requirements: [{ at: "visit", need: "source", level: "block" }] })).toEqual(['A requirement names the stage "visit", which is not in the stages.']);
    expect(problems({ requirements: [{ at: "survey", need: "field:deposit", level: "block" }] })).toEqual(['A requirement asks for the field "deposit", which is not in the fields.']);
    expect(problems({ followUpWorkdays: { new: 1, reaching: { visit: 2 } } })).toHaveLength(1);
    expect(problems({ nextSteps: { new: "Call", reaching: { visit: "Go" } } })).toHaveLength(1);
    expect(problems({ stages: stagesWith("new", { words: { repairs: "New repair" } }) })).toHaveLength(1);
    expect(problems({ lostReasons: [{ name: "No reply", kinds: ["repairs"] }] }).join(" ")).toContain('names the kind "repairs"');
  });

  it("waits only on a date the company keeps", () => {
    const fields = [...PROFILE_DOCUMENT.fields, { key: "fitting_on", label: "Fitting day", type: "date", missing: "Add the fitting day." }];
    expect(problems({ fields, stages: stagesWith("ordered", { dueField: "fitting_on" }) })).toEqual([]);
    const missing = 'The stage "ordered" waits on "fitting_on", which is not a date field.';
    expect(problems({ stages: stagesWith("ordered", { dueField: "fitting_on" }) })).toEqual([missing]);
    expect(problems({ stages: stagesWith("ordered", { dueField: "quote" }) })).toEqual(['The stage "ordered" waits on "quote", which is not a date field.']);
  });

  it("counts only stages an opportunity arrives at", () => {
    expect(problems({ countedStages: ["survey", "contract"] })).toEqual([]);
    for (const stage of ["visit", "new", "lost"]) expect(problems({ countedStages: [stage] })).toHaveLength(1);
    expect(problems({ countedStages: ["survey", "survey"] })).toEqual(['The counted stage "survey" is there twice.']);
  });

  it("leaves no kind without a reason to be lost for", () => {
    expect(problems({ cadence: undefined, lostReasons: [{ name: "Only wanted a price", kinds: ["fit"] }] })).toEqual(['The kind "care" has no lost reason to offer.']);
  });

  it("holds the cadence to words for every step, and a repeat it has", () => {
    const cadence = (change: Record<string, unknown>) => problems({ cadence: { ...PROFILE_DOCUMENT.cadence, ...change } }).join(" ");
    expect(cadence({ repeatFrom: 4 })).toContain("repeats from step 4, and it has 3");
    expect(cadence({ words: [{ say: "Call." }] })).toContain("3 steps and words for 1");
    expect(cadence({ wordsByReason: { "Moved house": PROFILE_DOCUMENT.cadence.words } })).toContain('the reason "Moved house", which is not in the lost reasons');
    expect(cadence({ wordsByReason: { "No reply": [{ say: "Call." }] } })).toContain('words for "No reply" are 1');
  });
});

describe("what the rules ask of a profile", () => {
  it("knows the first stage, the lost one, and which are open or won", () => {
    expect([firstStage(PROFILE), lostStage(PROFILE)]).toEqual(["new", "lost"]);
    expect([isOpenStage(PROFILE, "waiting"), isOpenStage(PROFILE, "ordered"), isOpenStage(PROFILE, "lost")]).toEqual([true, false, false]);
    expect([isWonStage(PROFILE, "fitted"), isWonStage(PROFILE, "lost")]).toEqual([true, false]);
  });

  it("reads a stage in the kind's own words, and a board of every kind in the stage's", () => {
    expect(stageLabel(PROFILE, "contract", "care")).toBe("Plan sent");
    expect(stageLabel(PROFILE, "contract", "fit")).toBe("Contract sent");
    expect(columnLabel(PROFILE, "contract", null)).toBe("Contract sent");
    expect(columnLabel(PROFILE, "contract", "care")).toBe("Plan sent");
  });

  it("offers a kind its own lost reasons, and knows the sources that need a referrer", () => {
    expect(lostReasonsFor(PROFILE, "care")).toEqual(["No reply", "Chose another company", "Kept their old plan"]);
    expect(referralSources(PROFILE)).toEqual(["Referral"]);
  });

  it("throws on a stage or kind the profile does not have, rather than guess", () => {
    expect(() => stageOf(PROFILE, "visit")).toThrow('no stage "visit"');
    expect(() => kindOf(PROFILE, "repairs")).toThrow('no kind "repairs"');
  });
});

describe("the reasons a deal is filed under in crm", () => {
  it("are crm's own, so no lost reason is refused when the deal is moved", () => {
    const crm = readFileSync("entities/crm/lib/deal-close.ts", "utf8");
    const reasons = /LOST_REASONS = new Set\(\[([^\]]*)\]\)/.exec(crm)?.[1] ?? "";
    expect([...reasons.matchAll(/"([^"]+)"/g)].map((m) => m[1])).toEqual([...CRM_LOST_REASONS]);
  });
});
