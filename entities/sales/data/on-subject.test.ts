import { beforeEach, describe, expect, it, vi } from "vitest";
import { opportunity, PIPELINE } from "./__fixtures__/records";

// What a subject typed on the form has already: the one open on it, or the one
// it is coming back from.

const about = vi.hoisted(() => vi.fn());
vi.mock("./opportunities", () => ({ opportunitiesAbout: about }));
vi.mock("@/kernel/identity/team-people", () => ({ peopleOnRecord: async () => new Map([["p-ann", { name: "Ann Example", archived: false }]]) }));

const { alreadyOn } = await import("./on-subject");

const LOST = { stage: "lost", details: { lost_reason: "No reply" } };
const on = async (...newestFirst: Parameters<typeof opportunity>[0][]) => {
  about.mockResolvedValue(newestFirst.map((o) => opportunity(o)));
  return (await alreadyOn(PIPELINE, ["sub-1"])).get("sub-1");
};

beforeEach(() => {
  about.mockReset();
});

describe("alreadyOn", () => {
  it("names the newest open one, last touched by its last activity", async () => {
    expect(await on({ dealId: "deal-2", stage: "contract", kind: "care", details: { last_activity_at: "2026-11-26T02:00:00Z" } }, { dealId: "deal-1" })).toEqual({
      dealId: "deal-2",
      kind: "care",
      stageName: "Plan sent",
      holder: "Ann Example",
      lastTouched: "2026-11-26T02:00:00Z",
      returning: false,
      lostReason: null,
    });
  });

  it("takes when it reached its stage when nothing was logged, and says when nobody holds it", async () => {
    expect(await on({ ownerId: null })).toMatchObject({ holder: null, lastTouched: "2026-11-25T02:00:00.000Z" });
  });

  it("names a lost one it is coming back from, with why it was lost", async () => {
    expect(await on(LOST)).toMatchObject({ returning: true, stageName: "Not now", lostReason: "No reply" });
  });

  it("names a finished one with no lost reason, and one still being delivered not at all", async () => {
    expect(await on({ stage: "fitted", details: { lost_reason: "stale" } })).toMatchObject({ returning: true, stageName: "Fitted", lostReason: null });
    expect(await on({ stage: "ordered" }, LOST)).toBeUndefined();
  });

  it("names the open one over a newer lost one", async () => {
    expect(await on({ dealId: "deal-2", ...LOST }, { dealId: "deal-1" })).toMatchObject({ dealId: "deal-1", returning: false });
  });
});
