import { beforeEach, describe, expect, it, vi } from "vitest";
import { answerOnlySelectedColumns, builderFor, calls, resetFake, script } from "@/kernel/data/testing/fake-company-os";
import { PAGE_ROWS, ReadFailure } from "@/kernel/data/read";

vi.mock("@/kernel/data/supabase", () => ({ companyOs: { from: (t: string) => builderFor(t) } }));

const cards = await import("./subject-cards");

const FAMILY = { prefix: "parcel:", except: "parcel:urgent" };
const LIVE = ["is", "archived_at", null];
const filtersOf = (i = 0) => calls[i].filters;

beforeEach(() => {
  resetFake();
  answerOnlySelectedColumns();
});

describe("cards by what they are linked to", () => {
  it("finds the one open card a subject has on a board, and says null when it has none", async () => {
    script("tasks", { data: [{ id: "card-1" }] }, { data: [] });
    expect(await cards.openCardOfSubject("b-1", "parcel:box", "s-1")).toBe("card-1");
    expect(filtersOf()).toEqual([["eq", "board_id", "b-1"], ["eq", "subject_type", "parcel:box"], ["eq", "subject_id", "s-1"], ["eq", "status", "open"], LIVE]);
    expect(await cards.openCardOfSubject("b-1", "parcel:box", "s-2")).toBeNull();
  });

  it("reads a family's open cards without the type it leaves out, with who made each and when", async () => {
    const row = { id: "card-1", subject_type: "parcel:box", subject_id: "s-1", due_date: null, metadata: { by: "p-1" }, created_at: "2026-11-01T00:00:00Z" };
    script("tasks", { data: [row] });
    expect(await cards.openCardsOfFamily("b-1", FAMILY)).toEqual([row]);
    expect(filtersOf()).toEqual([["eq", "board_id", "b-1"], ["filter", "subject_type", "like", "parcel:%"], ["neq", "subject_type", "parcel:urgent"], ["eq", "status", "open"], LIVE]);
  });

  it("says which of these subjects have an open card, and asks nothing for none", async () => {
    script("tasks", { data: [{ subject_type: "parcel:box", subject_id: "s-1" }] });
    expect(await cards.openSubjectsOfFamily("b-1", FAMILY, ["s-1", "s-2"])).toEqual([{ subject_type: "parcel:box", subject_id: "s-1" }]);
    expect(filtersOf()).toContainEqual(["in", "subject_id", ["s-1", "s-2"]]);
    expect(await cards.openSubjectsOfFamily("b-1", FAMILY, [])).toEqual([]);
    expect(calls).toHaveLength(1);
  });

  it("reads a type's open cards with who holds each, past the first page", async () => {
    const row = (i: number) => ({ id: `card-${i}`, subject_id: `s-${i}`, due_date: null, assignee_id: "p-1", metadata: null });
    script("tasks", { data: Array.from({ length: PAGE_ROWS }, (_, i) => row(i)) }, { data: [row(PAGE_ROWS)] });
    const out = await cards.openCardsOfType("b-1", "parcel:urgent");
    expect(out).toHaveLength(PAGE_ROWS + 1);
    expect(out[PAGE_ROWS]).toEqual(row(PAGE_ROWS));
    expect(filtersOf()).toEqual([["eq", "board_id", "b-1"], ["eq", "subject_type", "parcel:urgent"], ["eq", "status", "open"], LIVE]);
  });

  it("reads closed cards both ways a card closes, done or set aside", async () => {
    const row = { id: "card-1", subject_id: "s-1", status: "done", assignee_id: null, completed_at: "2026-11-02T00:00:00Z", metadata: null };
    script("tasks", { data: [row] });
    expect(await cards.closedCardsOfSubjects("b-1", "parcel:urgent", ["s-1"])).toEqual([row]);
    expect(filtersOf()).toEqual([["eq", "board_id", "b-1"], ["eq", "subject_type", "parcel:urgent"], ["in", "status", ["done", "not_doing"]], ["in", "subject_id", ["s-1"]], LIVE]);
  });

  it("reads subjects' cards at any stage with the column each sits in", async () => {
    const row = { id: "card-1", subject_id: "s-1", status: "open", board_column_id: "c-1", completed_at: null, metadata: null };
    script("tasks", { data: [row] });
    expect(await cards.liveCardsOfSubjectsOnBoard("b-1", "parcel:urgent", ["s-1"])).toEqual([row]);
    expect(filtersOf()).toEqual([["eq", "board_id", "b-1"], ["eq", "subject_type", "parcel:urgent"], ["in", "subject_id", ["s-1"]], LIVE]);
  });

  it("reads what reached Done since an instant", async () => {
    const row = { id: "card-1", subject_id: "s-1", due_date: "2026-11-02", metadata: { rule: "a" } };
    script("tasks", { data: [row] });
    expect(await cards.doneCardsOfTypeSince("b-1", "parcel:urgent", "2026-11-01T16:00:00.000Z")).toEqual([row]);
    expect(filtersOf()).toEqual([["eq", "board_id", "b-1"], ["eq", "subject_type", "parcel:urgent"], ["eq", "status", "done"], ["gte", "completed_at", "2026-11-01T16:00:00.000Z"], LIVE]);
  });

  it("reads one card with its board and stage, or null", async () => {
    const row = { id: "card-1", board_id: "b-1", status: "done", subject_id: "s-1", metadata: null };
    script("tasks", { data: [row] }, { data: [] });
    expect(await cards.linkedCard("card-1")).toEqual(row);
    expect(await cards.linkedCard("card-2")).toBeNull();
  });

  it("raises a failed read, so nobody takes it for no cards", async () => {
    script("tasks", { error: { message: "timeout" } });
    await expect(cards.openCardsOfType("b-1", "parcel:urgent")).rejects.toBeInstanceOf(ReadFailure);
  });
});
