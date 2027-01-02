import { beforeEach, describe, expect, it, vi } from "vitest";
import { builderFor, calls, resetFake, script } from "@/kernel/data/testing/fake-company-os";

vi.mock("@/kernel/data/supabase", () => ({ companyOs: { from: (t: string) => builderFor(t) } }));

import { claimGoalDraft, goalForDraftUpdate, reopenGoalDraft } from "./goal-draft-decisions";

// The database half of the coach's decision on a drafted goal (T2.134). The
// file's header promises that a decision is claimed only off "proposed" (so a
// double click writes one goal) and that an undo can never reopen a draft that
// became a goal; these pin both.

const MEETING = "11111111-1111-4111-8111-111111111111";

beforeEach(() => {
  resetFake();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("claimGoalDraft", () => {
  it("moves only a proposed draft, stamping who decided", async () => {
    script("coaching_one_on_ones", { data: [{ id: MEETING }], error: null });
    expect(await claimGoalDraft(MEETING, "accepted", "tm-1")).toEqual({ ok: true });
    const c = calls[0];
    expect(c.filters).toContainEqual(["eq", "id", MEETING]);
    expect(c.filters).toContainEqual(["eq", "goal_draft_state", "proposed"]);
    expect(c.payloads[0]).toMatchObject({ goal_draft_state: "accepted", goal_draft_decided_by: "tm-1" });
  });

  it("refuses a draft that was already decided", async () => {
    script("coaching_one_on_ones", { data: [], error: null });
    const res = await claimGoalDraft(MEETING, "dismissed", "tm-1");
    expect(res.ok).toBe(false);
  });

  it("reports a failed write rather than an already-decided draft", async () => {
    script("coaching_one_on_ones", { data: null, error: { message: "boom" } });
    expect(await claimGoalDraft(MEETING, "edited", "tm-1")).toEqual({ ok: false, error: "Could not save your decision." });
  });
});

describe("reopenGoalDraft", () => {
  it("reopens only from the state it names and clears the decision", async () => {
    script("coaching_one_on_ones", { data: [{ id: MEETING }], error: null });
    expect(await reopenGoalDraft(MEETING, "dismissed")).toEqual({ ok: true });
    expect(calls[0].filters).toContainEqual(["eq", "goal_draft_state", "dismissed"]);
    expect(calls[0].payloads[0]).toEqual({ goal_draft_state: "proposed", goal_draft_decided_at: null, goal_draft_decided_by: null });
  });

  it("has nothing to undo when the draft is no longer in that state", async () => {
    script("coaching_one_on_ones", { data: [], error: null });
    expect((await reopenGoalDraft(MEETING, "dismissed")).ok).toBe(false);
  });
});

describe("goalForDraftUpdate", () => {
  const row = {
    coaching_profile_id: "p-1",
    description_markdown: null,
    metric_unit: "days",
    start_value: 4,
    target_value: 2,
    status: "active",
    quarter_label: "2026-Q4",
    due_date: "2026-12-31",
    current_value: 3,
    stretch_markdown: null,
    objective_id: null,
    key_result_id: "kr-1",
  };

  it("reads the live goal with its ladder", async () => {
    script("goals", { data: row, error: null });
    const res = await goalForDraftUpdate("g-1", "p-1");
    expect(res).toMatchObject({ ok: true, goal: { ladder: { kind: "key_result", id: "kr-1" }, currentValue: 3 } });
  });

  it("treats another person's goal as no goal", async () => {
    script("goals", { data: { ...row, coaching_profile_id: "p-2" }, error: null });
    expect(await goalForDraftUpdate("g-1", "p-1")).toEqual({ ok: true, goal: null });
  });

  it("fails when the read fails, rather than answering no goal", async () => {
    script("goals", { data: null, error: { message: "boom" } });
    expect((await goalForDraftUpdate("g-1", "p-1")).ok).toBe(false);
  });
});
