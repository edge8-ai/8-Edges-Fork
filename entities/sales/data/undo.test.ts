import { beforeEach, describe, expect, it, vi } from "vitest";
import { calls, resetFake, script, timeline } from "@/kernel/data/testing/fake-company-os";
import { opportunity } from "./__fixtures__/records";
import { beforeNurture, beforeStep, undoFollowUp } from "./undo";

// Undo puts back what the last line kept, and only while that line is still the
// last, is the undoer's own, and the follow-up is still the date it set.

vi.mock("@/kernel/data/supabase", async () => {
  const { builderFor } = await import("@/kernel/data/testing/fake-company-os");
  return { companyOs: { from: builderFor }, companyOsUntyped: { from: builderFor } };
});

const ANN = { personId: "p-ann" };
const UNDO = { dealId: "deal-1", followUpOn: "2026-11-25" };
const BEFORE = { next_follow_up_on: "2026-11-23", next_step: "Call back", timing_note: null, timing_month: null };
const LINE = { id: "line-2", follow_up_on: "2026-11-25", logged_by: "p-ann", occurred_at: "2026-11-24T03:00:00Z", before: BEFORE };
const EARLIER = { ...LINE, id: "line-1", occurred_at: "2026-11-20T03:00:00Z" };
const NOT_UNDONE = { ok: false, error: "It has changed since, so it was not undone. Open the opportunity to put it right." };

function given(over: { followUpOn?: string | null; lines?: unknown[]; restored?: unknown[] } = {}) {
  script("sales_opportunities", { data: [{ next_follow_up_on: over.followUpOn === undefined ? "2026-11-25" : over.followUpOn }] }, { data: over.restored ?? [{ deal_id: "deal-1" }] });
  script("sales_activity", { data: over.lines ?? [LINE, EARLIER] }, {});
}
const update = () => calls.find((c) => c.table === "sales_opportunities" && c.ops.includes("update"));
const removed = () => calls.find((c) => c.table === "sales_activity" && c.ops.includes("delete"));

beforeEach(() => {
  resetFake();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("undoFollowUp", () => {
  it("puts the opportunity back first, then takes the line away", async () => {
    given();
    expect(await undoFollowUp(UNDO, ANN)).toEqual({ ok: true });
    expect(update()?.payloads[0]).toEqual({ ...BEFORE, last_activity_at: EARLIER.occurred_at });
    expect(update()?.filters).toEqual([["eq", "deal_id", "deal-1"], ["eq", "next_follow_up_on", "2026-11-25"]]);
    expect(removed()?.filters).toEqual([["eq", "id", "line-2"]]);
    expect(timeline().slice(-2)).toEqual(["sales_opportunities:update", "sales_activity:delete"]);
  });

  it("puts back the cadence's place too, for a step that kept in touch", async () => {
    given({ followUpOn: null, lines: [{ ...LINE, before: { ...BEFORE, nurture: { step: 1, stopped_at: null, stop_reason: null } } }] });
    expect(await undoFollowUp({ ...UNDO, followUpOn: null }, ANN)).toEqual({ ok: true });
    expect(update()?.payloads[0]).toEqual({ ...BEFORE, last_activity_at: null, nurture_step: 1, nurture_stopped_at: null, nurture_stop_reason: null });
    expect(update()?.filters).toContainEqual(["is", "next_follow_up_on", null]);
  });

  it.each([
    ["the follow-up has moved since", { followUpOn: "2026-12-01" }, ANN],
    ["the last line is somebody else's", { lines: [{ ...LINE, logged_by: "p-bo" }] }, ANN],
    ["there is no line", { lines: [] }, ANN],
    ["the undoer is nobody on record", { lines: [{ ...LINE, logged_by: null }] }, { personId: null }],
  ])("refuses, changing nothing, when %s", async (_, state, actor) => {
    given(state);
    expect(await undoFollowUp(UNDO, actor)).toEqual(NOT_UNDONE);
    expect(update()).toBeUndefined();
    expect(removed()).toBeUndefined();
  });

  it("refuses when it changed between the read and the write, and keeps the line", async () => {
    given({ restored: [] });
    expect(await undoFollowUp(UNDO, ANN)).toEqual(NOT_UNDONE);
    expect(removed()).toBeUndefined();
  });

  it("has nothing to put back from a line that kept nothing", async () => {
    given({ lines: [{ ...LINE, before: null }] });
    expect(await undoFollowUp(UNDO, ANN)).toEqual({ ok: false, error: "This line has nothing to undo. Open the opportunity to put it right." });
  });

  it("says the line stayed when only that failed", async () => {
    script("sales_opportunities", { data: [{ next_follow_up_on: "2026-11-25" }] }, { data: [{ deal_id: "deal-1" }] });
    script("sales_activity", { data: [LINE] }, { error: { message: "timeout" } });
    expect(await undoFollowUp(UNDO, ANN)).toMatchObject({ ok: false, error: expect.stringContaining("the logged line could not be taken away") });
  });
});

describe("undoing a step that moved the stage", () => {
  const stage = { from: "lost", to: "new", entered_at: "2026-10-01T02:00:00Z", lost_reason: "No reply" };
  const lines = [{ ...LINE, before: { ...BEFORE, stage } }];

  it("moves it back first, and puts back the stage's own clock and reason", async () => {
    given({ lines });
    const moveBack = vi.fn(async () => null);
    expect(await undoFollowUp(UNDO, ANN, moveBack)).toEqual({ ok: true });
    expect(moveBack).toHaveBeenCalledWith(stage);
    expect(update()?.payloads[0]).toMatchObject({ stage_entered_at: stage.entered_at, lost_reason: "No reply" });
    // The move back changed the follow-up, so its date is not asked for again.
    expect(update()?.filters).toEqual([["eq", "deal_id", "deal-1"]]);
  });

  it("changes nothing when it could not be moved back, or by a caller that cannot move", async () => {
    given({ lines });
    expect(await undoFollowUp(UNDO, ANN, async () => "It has moved since.")).toEqual({ ok: false, error: "It has moved since." });
    resetFake();
    given({ lines });
    expect(await undoFollowUp(UNDO, ANN)).toEqual(NOT_UNDONE);
    expect(update()).toBeUndefined();
  });
});

describe("what a step keeps", () => {
  it("is the follow-up, the next step and the timing, and the cadence's place for keeping in touch", () => {
    const at = opportunity({ stage: "lost", details: { next_step: "Call back", nurture_step: 3 } });
    expect(beforeStep(at)).toEqual({ next_follow_up_on: "2026-11-30", next_step: "Call back", timing_note: null, timing_month: null });
    expect(beforeNurture(at)).toEqual({ ...beforeStep(at), nurture: { step: 3, stopped_at: null, stop_reason: null } });
  });
});
