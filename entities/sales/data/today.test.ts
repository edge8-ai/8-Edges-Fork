import { beforeEach, describe, expect, it, vi } from "vitest";
import { EVERYONE } from "../lib/rules/due";
import { opportunity, PIPELINE } from "./__fixtures__/records";
import type { Opportunity, OpportunityRow } from "./opportunities";

// Today: whose follow-ups it holds, and what is said behind each. The groups
// themselves are the rule's own test.

const { all, last } = vi.hoisted(() => ({ all: [] as unknown[], last: new Map<string, string>() }));
vi.mock("./opportunities", () => ({
  opportunitiesOn: async () => all,
  opportunityRows: async (list: Opportunity[]) =>
    list.map(
      (o) =>
        ({
          id: o.dealId,
          stage: o.stage.key,
          note: o.details.note,
          timingNote: o.details.timing_note,
          timingMonth: o.details.timing_month,
          ownerName: o.ownerId,
          step: { text: "", due: o.details.next_follow_up_on, ...(o.stage.key === "waiting" ? { confirm: true } : {}) },
        }) as OpportunityRow,
    ),
}));
vi.mock("./activity", () => ({ lastActivityOf: async () => last }));
vi.mock("./follow-ups", () => ({ holidaysAround: async () => new Set<string>() }));

const { loadToday } = await import("./today");

const TODAY = "2026-11-26";
const ids = (list: readonly { id: string }[]) => list.map((r) => r.id);

beforeEach(() => {
  last.clear();
  all.length = 0;
  all.push(
    opportunity({ dealId: "anns-due", stage: "quoted", details: { next_follow_up_on: TODAY } }),
    opportunity({ dealId: "bos-due", stage: "quoted", ownerId: "p-bo", details: { next_follow_up_on: "2026-11-25" } }),
    opportunity({ dealId: "bos-later", stage: "quoted", ownerId: "p-bo", details: { next_follow_up_on: "2026-12-01" } }),
    opportunity({ dealId: "nobodys-new", ownerId: null, details: { next_follow_up_on: TODAY } }),
    opportunity({ dealId: "anns-won", stage: "ordered", closedAt: "2026-11-10T02:00:00Z", details: { next_follow_up_on: null } }),
    opportunity({ dealId: "bos-won", stage: "fitted", ownerId: "p-bo", kind: "care", closedAt: "2026-11-12T02:00:00Z", details: { next_follow_up_on: null } }),
    opportunity({ dealId: "old-win", stage: "ordered", closedAt: "2026-10-31T02:00:00Z", details: { next_follow_up_on: null } }),
  );
});

describe("whose follow-ups it holds", () => {
  it("is only the viewer's own on their Today", async () => {
    const page = await loadToday(PIPELINE, "p-ann", TODAY);
    expect(ids(page.groups.important)).toEqual(["anns-due"]);
    expect([page.groups.must, page.groups.attention]).toEqual([[], []]);
    expect(page.wonThisMonth).toEqual({ fit: 1, care: 0 });
  });

  it("is everyone's for whoever runs the team, those nobody has included, each saying whose it is", async () => {
    const page = await loadToday(PIPELINE, EVERYONE, TODAY);
    expect(ids(page.groups.must)).toEqual(["nobodys-new"]);
    expect(page.groups.important.map((r) => [r.id, r.ownerName])).toEqual([
      ["bos-due", "p-bo"],
      ["anns-due", "p-ann"],
    ]);
    expect(ids(page.groups.attention)).toEqual(["bos-later"]);
    expect(page.wonThisMonth).toEqual({ fit: 1, care: 1 });
  });

  it("is nobody's for a login with no person on record", async () => {
    const page = await loadToday(PIPELINE, null, TODAY);
    expect(Object.values(page.groups).flat()).toEqual([]);
  });
});

describe("what is behind a step", () => {
  const whyOf = async (over: Parameters<typeof opportunity>[0]) => {
    all.length = 0;
    all.push(opportunity({ stage: "quoted", ...over, details: { next_follow_up_on: TODAY, ...over?.details } }));
    const { groups } = await loadToday(PIPELINE, "p-ann", TODAY);
    return Object.values(groups).flat()[0].why;
  };

  it("is the last thing said, then the customer's own timing", async () => {
    last.set("deal-1", "Call, Fri 20 Nov: Quote discussed");
    expect(await whyOf({ details: { timing_note: "After the holidays", timing_month: "2027-02-01" } })).toBe("Call, Fri 20 Nov: Quote discussed · Their timing: After the holidays, February 2027");
  });

  it("is the timing first for one waiting on the month they chose", async () => {
    last.set("deal-1", "Call, Fri 20 Nov");
    expect(await whyOf({ stage: "waiting", details: { timing_month: "2026-11-01" } })).toBe("Their timing: November 2026 · Call, Fri 20 Nov");
  });

  it("is the note it came in with when nothing was logged, or nothing", async () => {
    expect(await whyOf({ details: { note: "Wants it by summer" } })).toBe("Note: Wants it by summer");
    expect(await whyOf({})).toBeNull();
  });
});

it("offers the days and months a follow-up can be set to", async () => {
  const { choices } = await loadToday(PIPELINE, "p-ann", TODAY);
  expect(choices.picks[0]).toEqual({ key: "tomorrow", label: "Tomorrow", on: "Fri 27 Nov" });
  expect(choices.months).toHaveLength(12);
});
