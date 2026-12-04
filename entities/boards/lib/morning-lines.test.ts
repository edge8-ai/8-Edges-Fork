import { describe, expect, it, vi } from "vitest";

// The module reads tasks through the service client; these tests only exercise
// the rule, so the client is a stub that is never queried.
vi.mock("@/kernel/data/supabase", () => ({ companyOs: { from: () => ({}) } }));

import { lateOnTheBoard, type LateCandidate, type LateLane } from "./morning-lines";

const TODAY = "2026-12-02";
const lanes: LateLane[] = [
  { id: "todo", name: "To do", is_done: false, is_not_doing: false },
  { id: "waiting", name: "Waiting", is_done: false, is_not_doing: false },
  { id: "done", name: "Done", is_done: true, is_not_doing: false },
  { id: "not-doing", name: "Not Doing", is_done: false, is_not_doing: true },
];
const card = (over: Partial<LateCandidate> = {}): LateCandidate => ({
  assignee_id: "p1",
  status: "open",
  due_date: "2026-11-20",
  board_column_id: "todo",
  metadata: {},
  ...over,
});

describe("lateOnTheBoard", () => {
  it("counts an open card in a working lane past its date", () => {
    expect(lateOnTheBoard([card()], lanes, TODAY)).toHaveLength(1);
  });

  it("does not count a card due today, or one with no date", () => {
    expect(lateOnTheBoard([card({ due_date: TODAY }), card({ due_date: null })], lanes, TODAY)).toEqual([]);
  });

  it("does not count a card set aside in Not Doing", () => {
    expect(lateOnTheBoard([card({ status: "not_doing", board_column_id: "not-doing" })], lanes, TODAY)).toEqual([]);
  });

  it("does not count a done card", () => {
    expect(lateOnTheBoard([card({ status: "done", board_column_id: "done" })], lanes, TODAY)).toEqual([]);
  });

  it("does not count a card parked in Waiting", () => {
    expect(lateOnTheBoard([card({ board_column_id: "waiting" })], lanes, TODAY)).toEqual([]);
  });

  it("does not count a snoozed card until it wakes", () => {
    const snoozed = card({ metadata: { snoozed_until: "2026-12-05" } });
    expect(lateOnTheBoard([snoozed], lanes, TODAY)).toEqual([]);
    expect(lateOnTheBoard([snoozed], lanes, "2026-12-05")).toHaveLength(1);
  });

  it("counts a card whose lane is unknown by its own status", () => {
    expect(lateOnTheBoard([card({ board_column_id: null })], lanes, TODAY)).toHaveLength(1);
  });
});
