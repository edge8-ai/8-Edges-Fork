import { beforeEach, describe, expect, it, vi } from "vitest";
import { calls, resetFake, script } from "@/kernel/data/testing/fake-company-os";
import { profileWith } from "../lib/__fixtures__/profile";
import { opportunity, pipelineOf } from "./__fixtures__/records";
import type { Opportunity, OpportunityRow } from "./opportunities";

// How the month is going, by kind and never by person, and the viewer's own
// week, which only they are shown.

vi.mock("@/kernel/data/supabase", async () => {
  const { builderFor } = await import("@/kernel/data/testing/fake-company-os");
  return { companyOs: { from: builderFor }, companyOsUntyped: { from: builderFor } };
});
const { all, movesOfDeals } = vi.hoisted(() => ({ all: [] as Opportunity[], movesOfDeals: vi.fn() }));
vi.mock("@/entities/crm", () => ({ movesOfDeals }));
vi.mock("./opportunities", () => ({
  opportunitiesOn: async () => all,
  opportunityRows: async (list: Opportunity[]) => list.map((o) => ({ stage: o.stage.key, step: { text: "", due: o.details.next_follow_up_on } }) as OpportunityRow),
}));
vi.mock("./follow-ups", () => ({ holidaysAround: async () => new Set<string>() }));
vi.mock("@/kernel/identity/team-people", () => ({ peopleOnRecord: async () => new Map([["p-ann", { name: "Ann Example", archived: false }]]) }));

const { loadMyWeek, loadProgress } = await import("./progress");
const { withHistory } = await import("./stage-history");

const TODAY = "2026-11-27";
const PIPELINE = pipelineOf(profileWith({ countedStages: ["quoted"] }));
const one = (over: Parameters<typeof opportunity>[0]) => opportunity({ pipeline: PIPELINE, ...over });

beforeEach(() => {
  resetFake();
  all.length = 0;
  movesOfDeals.mockReset().mockResolvedValue([]);
});

describe("loadProgress", () => {
  beforeEach(() => {
    all.push(
      one({ dealId: "won-1", stage: "ordered", closedAt: "2026-11-10T02:00:00Z", details: { stage_entered_at: "2026-11-10T02:00:00Z" } }),
      one({ dealId: "won-2", stage: "ordered", ownerId: null, closedAt: "2026-11-03T02:00:00Z", details: { stage_entered_at: "2026-11-03T02:00:00Z", source: "Phone" } }),
      one({ dealId: "won-before", stage: "fitted", closedAt: "2026-10-20T02:00:00Z", details: { stage_entered_at: "2026-10-20T02:00:00Z" } }),
      one({ dealId: "quiet", stage: "survey", details: { stage_entered_at: "2026-11-02T02:00:00Z" } }),
      one({ dealId: "open", kind: "care" }),
    );
    movesOfDeals.mockResolvedValue([
      { deal_id: "won-1", to_stage_id: "st-quoted", moved_at: "2026-11-05T02:00:00Z" },
      { deal_id: "won-1", to_stage_id: "st-ordered", moved_at: "2026-11-10T02:00:00Z" },
      // Quoted before this month, so it is not this month's.
      { deal_id: "won-2", to_stage_id: "st-quoted", moved_at: "2026-10-28T02:00:00Z" },
      { deal_id: "won-2", to_stage_id: "st-ordered", moved_at: "2026-11-03T02:00:00Z" },
    ]);
    script("sales_targets", { data: [{ kind: "fit", measure: "won", figure: 4 }, { kind: "fit", measure: "quoted", figure: 6 }] });
    script("sales_subjects", { data: [{ id: "sub-1", name: "14 Example Street", detail: "Exampleville" }] });
  });

  it("counts each kind's wins, counted stages, open and quiet ones, against its targets", async () => {
    const { kinds } = await loadProgress(PIPELINE, TODAY);
    expect(kinds.fit).toMatchObject({ wonOn: ["2026-11-03", "2026-11-10"], reached: { quoted: 1 }, targets: { won: 4, quoted: 6 }, open: 1, stalled: 1 });
    expect(kinds.fit.days.at(-1)).toMatchObject({ day: 27, count: 2 });
    expect(kinds.care).toMatchObject({ wonOn: [], reached: { quoted: 0 }, targets: { won: null, quoted: null }, open: 1, stalled: 0 });
  });

  it("reads the history only of those that moved this month", async () => {
    await loadProgress(PIPELINE, TODAY);
    expect(movesOfDeals).toHaveBeenCalledWith(["won-1", "won-2", "quiet", "open"]);
  });

  it("gives no figure for a person: names are on the latest wins alone", async () => {
    const progress = await loadProgress(PIPELINE, TODAY);
    expect(progress.wins).toEqual([
      { dealId: "won-1", on: "2026-11-10", subject: "14 Example Street, Exampleville", kind: "fit", owner: "Ann Example", source: "Website" },
      { dealId: "won-2", on: "2026-11-03", subject: "14 Example Street, Exampleville", kind: "fit", owner: null, source: "Phone" },
      { dealId: "won-before", on: "2026-10-20", subject: "14 Example Street, Exampleville", kind: "fit", owner: "Ann Example", source: "Website" },
    ]);
    expect(JSON.stringify(progress.kinds)).not.toMatch(/Ann|p-ann/);
  });
});

describe("withHistory", () => {
  it("takes one with no log as where it is since it came in, and skips a stage taken off the pipeline", async () => {
    movesOfDeals.mockResolvedValue([{ deal_id: "deal-1", to_stage_id: "st-gone", moved_at: "2026-11-26T02:00:00Z" }]);
    const [before] = await withHistory([one({ stage: "survey" })]);
    expect(before.moves).toEqual([{ stage: "survey", at: "2026-11-25T02:00:00.000Z" }]);
    expect(before.reached).toEqual({ new: "2026-11-25", survey: "2026-11-25" });
    expect(await withHistory([])).toEqual([]);
  });
});

describe("loadMyWeek", () => {
  const line = (deal_id: string, on: string, over: Record<string, unknown> = {}) => ({ deal_id, kind: "call", follow_up_on: "2026-12-01", logged_by: "p-ann", occurred_at: `${on}T02:00:00Z`, ...over });

  it("counts the viewer's own lines, and one late by a date somebody else set", async () => {
    all.push(one({ dealId: "deal-1" }));
    script("sales_activity", { data: [{ deal_id: "deal-1" }, { deal_id: "elsewhere" }] }, { data: [line("deal-1", "2026-11-20", { logged_by: "p-bo", follow_up_on: "2026-11-23" }), line("deal-1", "2026-11-25")] });
    expect(await loadMyWeek(PIPELINE, "p-ann", TODAY)).toMatchObject({ calls: 1, followUps: 1, late: 1 });
    expect(calls[0].filters).toEqual([["eq", "logged_by", "p-ann"], ["gte", "occurred_at", "2026-10-30T17:00:00.000Z"]]);
    // Only what is on this pipeline.
    expect(calls[1].filters).toEqual([["in", "deal_id", ["deal-1"]]]);
  });

  it("has no streak while one of the viewer's own is overdue; another's does not end it", async () => {
    all.push(one({ dealId: "bos", ownerId: "p-bo", details: { next_follow_up_on: "2026-11-20" } }));
    script("sales_activity", { data: [] });
    expect((await loadMyWeek(PIPELINE, "p-ann", TODAY)).streak).toBeGreaterThan(0);
    all.push(one({ details: { next_follow_up_on: "2026-11-20" } }));
    script("sales_activity", { data: [] });
    expect((await loadMyWeek(PIPELINE, "p-ann", TODAY)).streak).toBe(0);
  });
});
