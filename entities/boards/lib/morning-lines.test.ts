import { describe, expect, it, vi } from "vitest";

// The module reads tasks through the service client; these tests only exercise
// the rule, so the client is a stub that is never queried.
vi.mock("@/kernel/data/supabase", () => ({ companyOs: { from: () => ({}) } }));

import { lateOnTheBoard, revenueBoardLines, type LateCandidate, type LateLane, type RevenueCard } from "./morning-lines";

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

describe("revenueBoardLines", () => {
  const revenueLanes: LateLane[] = [...lanes, { id: "doing", name: "Doing", is_done: false, is_not_doing: false }];
  const names = new Map([["p1", "Ivy"], ["p2", "Bao"]]);
  const href = (id: string) => `/team/boards/${id}`;
  const rc = (title: string, over: Partial<RevenueCard> = {}): RevenueCard => ({ ...card({ due_date: null }), title, board_id: "rev", ...over });

  it("gives each person one line: Doing by title, then due-today and overdue counts, in name order", () => {
    const lines = revenueBoardLines(
      [
        rc("Call Nike", { assignee_id: "p2", board_column_id: "doing" }),
        rc("Publish campaigns", { due_date: TODAY }),
        rc("Lock the series", { due_date: "2026-11-30" }),
      ],
      revenueLanes,
      TODAY,
      names,
      href,
    );
    expect(lines).toEqual([
      { who: "Bao", text: "Doing: Call Nike.", href: "/team/boards/rev" },
      { who: "Ivy", text: "Nothing in Doing (2 open cards). 1 due today, 1 overdue.", href: "/team/boards/rev" },
    ]);
  });

  it("folds titles past three and leaves out closed and unassigned cards", () => {
    const doing = ["A", "B", "C", "D"].map((t) => rc(t, { board_column_id: "doing" }));
    const lines = revenueBoardLines(
      [...doing, rc("Shipped", { status: "done", board_column_id: "done" }), rc("Nobody's", { assignee_id: null, board_column_id: "doing" })],
      revenueLanes,
      TODAY,
      names,
      href,
    );
    expect(lines).toEqual([{ who: "Ivy", text: "Doing: A; B; C; and 1 more.", href: "/team/boards/rev" }]);
  });

  it("does not call a card in Waiting overdue", () => {
    const lines = revenueBoardLines([rc("Waiting on legal", { board_column_id: "waiting", due_date: "2026-11-01" })], revenueLanes, TODAY, names, href);
    expect(lines.map((l) => l.text)).toEqual(["Nothing in Doing (1 open card)."]);
  });
});
