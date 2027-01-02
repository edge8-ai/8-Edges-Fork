import { beforeEach, describe, expect, it, vi } from "vitest";
import { answerOnlySelectedColumns, builderFor, calls, resetFake, script } from "@/kernel/data/testing/fake-company-os";
import { scriptBoard, scriptNoBoard } from "./__fixtures__/board";
import type { CardBoard } from "./card-board";

// The boards door over the scripted database: its reads and edits run for real, and what opens or
// moves a card is a spy.
const { bearCard, landCardAsSystem, ensureMember } = vi.hoisted(() => ({ bearCard: vi.fn(), landCardAsSystem: vi.fn(), ensureMember: vi.fn() }));
vi.mock("@/entities/boards", async () => ({
  ...(await vi.importActual<typeof import("@/entities/boards/data/subject-cards")>("@/entities/boards/data/subject-cards")),
  ...(await vi.importActual<typeof import("@/entities/boards/lib/board-directory")>("@/entities/boards/lib/board-directory")),
  ...(await vi.importActual<typeof import("@/entities/boards/lib/sync-edits")>("@/entities/boards/lib/sync-edits")),
  bearCard,
  landCardAsSystem,
  ensureMember,
}));
vi.mock("@/kernel/data/supabase", () => ({ companyOs: { from: (t: string) => builderFor(t) }, companyOsUntyped: { from: (t: string) => builderFor(t) } }));

import { pinItem, readOpenPinsOfItems, readPinnedItemIds, refreshPins } from "./pins";

// Invented records.
const SRC = "00000000-0000-4000-8000-000000000001";
const OTHER = "00000000-0000-4000-8000-000000000002";
const item = { id: `inspection:${SRC}`, kind: "inspection", sourceId: SRC, unitId: "unit-1", title: "Exit inspection", address: "1 Example St, Sampleton VIC 3000", date: "2026-11-12" };
const list = { memberId: "m-1", name: "Mika" };
const by = { personId: "p-noor", label: "Noor" };
const board: CardBoard = { id: "b-prop", todoColumnId: "c-todo", doneColumnId: "c-done", waitingColumnId: null, mustCards: "write" };
/** An open pin as the board holds it. */
const pin = (id: string, subject: string, sourceId: string, over: Record<string, unknown> = {}) => ({
  id,
  subject_type: `property:${subject}`,
  subject_id: sourceId,
  due_date: "2026-11-12",
  metadata: { item_id: `${subject}:${sourceId}`, unit_id: "unit-1", pinned_by: "p-noor" },
  created_at: "2026-11-05T01:00:00+00:00",
  ...over,
});
const taskCalls = () => calls.filter((c) => c.table === "tasks");
const updates = () => taskCalls().filter((c) => c.ops.includes("update"));

beforeEach(() => {
  resetFake();
  answerOnlySelectedColumns();
  bearCard.mockReset().mockResolvedValue({ ok: true, id: "card-1", completed: false });
  landCardAsSystem.mockReset().mockResolvedValue({ ok: true });
  ensureMember.mockReset().mockResolvedValue(null);
});

describe("pinItem", () => {
  it("makes one card in To do for whoever pins it, linked to the item, and says whose list it came from", async () => {
    scriptBoard();
    script("tasks", { data: [] });
    expect(await pinItem({ item, list, by })).toEqual({ ok: true, cardId: "card-1", already: false });
    expect(bearCard).toHaveBeenCalledWith({
      card: {
        board_id: "b-prop",
        board_column_id: "c-todo",
        title: "Inspection · Exit inspection · 1 Example St, Sampleton VIC 3000",
        priority: "p3",
        assignee_id: "p-noor",
        due_date: "2026-11-12",
        subject_type: "property:inspection",
        subject_id: SRC,
        metadata: { source: "property", item_id: item.id, unit_id: "unit-1", pinned_by: "p-noor", pinned_for_member: "m-1", pinned_for: "Mika" },
      },
      actor: { label: "Property lists", personId: "p-noor", isAdmin: true },
      logNote: "Pinned from the property lists by Noor",
    });
    expect(ensureMember).toHaveBeenCalledWith("b-prop", "p-noor");
  });

  it("answers with the open card instead of a second one", async () => {
    scriptBoard();
    script("tasks", { data: [{ id: "card-open" }] });
    expect(await pinItem({ item, list, by })).toEqual({ ok: true, cardId: "card-open", already: true });
    expect(bearCard).not.toHaveBeenCalled();
  });

  it("answers with the other pin when two land at once and the database refuses this one", async () => {
    scriptBoard();
    script("tasks", { data: [] }, { data: [{ id: "card-first" }] });
    bearCard.mockResolvedValue({ ok: false, error: "duplicate key", code: "23505" });
    expect(await pinItem({ item, list, by })).toEqual({ ok: true, cardId: "card-first", already: true });
  });

  it("keys a quote's pin by its job, so it stays pinned once the quote is approved", async () => {
    scriptBoard();
    script("tasks", { data: [] });
    await pinItem({ item: { ...item, id: `job:${SRC}`, kind: "quote", title: "Repaint" }, list, by });
    expect(bearCard.mock.calls[0][0].card).toMatchObject({ subject_type: "property:job", title: "Quote · Repaint · 1 Example St, Sampleton VIC 3000" });
  });

  it("says why it could not: no board, an id a card cannot carry, or a card that did not save", async () => {
    scriptNoBoard();
    expect(await pinItem({ item, list, by })).toMatchObject({ ok: false, error: expect.stringContaining("No Workboard board") });
    scriptBoard();
    expect(await pinItem({ item: { ...item, sourceId: "2001" }, list, by })).toMatchObject({ ok: false, error: expect.stringContaining("can't be pinned") });
    expect(taskCalls()).toEqual([]);
    scriptBoard();
    script("tasks", { data: [] });
    bearCard.mockResolvedValue({ ok: false, error: "insert failed" });
    expect(await pinItem({ item, list, by })).toEqual({ ok: false, error: "insert failed" });
  });
});

describe("readPinnedItemIds", () => {
  it("says which items have an open pin, never counting a must do's card", async () => {
    scriptBoard();
    script("tasks", { data: [{ subject_type: "property:inspection", subject_id: SRC }, { subject_type: "property:must", subject_id: SRC }] });
    expect([...(await readPinnedItemIds([{ sourceId: SRC }]))]).toEqual([item.id]);
    expect(taskCalls()[0].filters).toContainEqual(["neq", "subject_type", "property:must"]);
  });

  it("asks only about ids a card can carry, so another numbering never fails the list", async () => {
    scriptBoard();
    script("tasks", { data: [] });
    await readPinnedItemIds([{ sourceId: SRC }, { sourceId: "2001" }]);
    expect(taskCalls()[0].filters).toContainEqual(["in", "subject_id", [SRC]]);
    resetFake();
    expect((await readPinnedItemIds([{ sourceId: "2001" }])).size).toBe(0);
    expect(calls).toEqual([]);
  });

  it("says none is pinned when there is no property board", async () => {
    scriptNoBoard();
    expect((await readPinnedItemIds([{ sourceId: SRC }])).size).toBe(0);
  });
});

describe("readOpenPinsOfItems", () => {
  it("gives these items' pins with who pinned each and when, and reads nothing for none", async () => {
    script("tasks", { data: [pin("card-a", "inspection", SRC), pin("card-b", "task", OTHER)] });
    expect(await readOpenPinsOfItems("b-prop", new Set([item.id]))).toEqual([
      { id: "card-a", itemId: item.id, by: "p-noor", on: "2026-11-05T01:00:00+00:00", dueOn: "2026-11-12", metadata: pin("card-a", "inspection", SRC).metadata },
    ]);
    resetFake();
    expect(await readOpenPinsOfItems("b-prop", new Set())).toEqual([]);
    expect(calls).toEqual([]);
  });
});

describe("refreshPins", () => {
  it("closes a pin whose item left the lists, and moves another to its item's date", async () => {
    script("tasks", { data: [pin("card-gone", "task", OTHER), pin("card-moved", "inspection", SRC)] }, { data: null });
    script("property_items", { data: [{ item_id: item.id, item_date: "2026-11-19", unit_id: "unit-1" }] });
    expect(await refreshPins(board)).toEqual({ closed: 1, redated: 1, failures: [] });
    expect(landCardAsSystem).toHaveBeenCalledTimes(1);
    expect(landCardAsSystem).toHaveBeenCalledWith({ taskId: "card-gone", toColumnId: "c-done", label: "Property lists: the item left the list" });
    expect(updates().map((u) => [u.payloads[0], u.filters])).toEqual([[{ due_date: "2026-11-19" }, [["eq", "id", "card-moved"]]]]);
  });

  it("gives a pin with no property its item's, and writes nothing for one that is right", async () => {
    const old = pin("card-old", "inspection", SRC, { metadata: { item_id: item.id } });
    script("tasks", { data: [old, pin("card-right", "task", OTHER)] }, { data: null });
    script("property_items", { data: [{ item_id: item.id, item_date: "2026-11-12", unit_id: "unit-1" }, { item_id: `task:${OTHER}`, item_date: "2026-11-12", unit_id: "unit-1" }] });
    expect(await refreshPins(board)).toEqual({ closed: 0, redated: 0, failures: [] });
    expect(updates().map((u) => u.payloads[0])).toEqual([{ metadata: { item_id: item.id, unit_id: "unit-1" } }]);
  });

  it("keeps each write that fails and goes on", async () => {
    script("tasks", { data: [pin("card-gone", "task", OTHER), pin("card-moved", "inspection", SRC)] }, { error: { message: "timeout" } });
    script("property_items", { data: [{ item_id: item.id, item_date: "2026-11-19", unit_id: "unit-1" }] });
    landCardAsSystem.mockResolvedValue({ ok: false, error: "column gone" });
    expect(await refreshPins(board)).toEqual({ closed: 0, redated: 0, failures: ["close card-gone: column gone", "update card-moved: timeout"] });
  });

  it("never closes or moves a must do's card, even one the read brings back", async () => {
    script("tasks", { data: [pin("card-must", "must", OTHER)] });
    expect(await refreshPins(board)).toEqual({ closed: 0, redated: 0, failures: [] });
    expect(taskCalls()[0].filters).toContainEqual(["neq", "subject_type", "property:must"]);
    expect(landCardAsSystem).not.toHaveBeenCalled();
    expect(updates()).toEqual([]);
  });

  it("closes nothing when the items cannot be read", async () => {
    script("tasks", { data: [pin("card-a", "inspection", SRC)] });
    script("property_items", { error: { message: "timeout" } });
    await expect(refreshPins(board)).rejects.toThrow("the pinned items");
    expect(landCardAsSystem).not.toHaveBeenCalled();
  });
});
