import { beforeEach, describe, expect, it, vi } from "vitest";
import { ReadFailure } from "@/kernel/data/read";
import { answerOnlySelectedColumns, builderFor, calls, resetFake, script } from "@/kernel/data/testing/fake-company-os";
import { mustCardSubjectId } from "../lib/must-cards";
import { BOARD_ID, scriptBoard, scriptNoBoard } from "./__fixtures__/board";

vi.mock("@/entities/boards", async () => ({
  ...(await vi.importActual<typeof import("@/entities/boards/data/subject-cards")>("@/entities/boards/data/subject-cards")),
  ...(await vi.importActual<typeof import("@/entities/boards/lib/board-directory")>("@/entities/boards/lib/board-directory")),
}));
vi.mock("@/kernel/data/supabase", () => ({ companyOs: { from: (t: string) => builderFor(t) }, companyOsUntyped: { from: (t: string) => builderFor(t) } }));

import { readMustCardLinks } from "./must-card-links";

type Row = { id: string; stage: number; shadow: boolean };
const row = (id: string, over: Partial<Row> = {}): Row => ({ id, stage: 1, shadow: false, ...over });
const NOTICE = row("arrears:t-1:2026-11-01");
const REPORT = row("inspection_report:i-2");
const FINAL = row("final_report:v-3");
const card = (id: string, r: Row, over: Record<string, unknown> = {}) => ({ id, subject_id: mustCardSubjectId(r), status: "open", board_column_id: "c-todo", completed_at: null, metadata: {}, ...over });
const inDone = (completedAt: string) => ({ status: "done", board_column_id: "c-done", completed_at: completedAt });
const ASIDE = { status: "not_doing", board_column_id: "c-not" };
const taskReads = () => calls.filter((c) => c.table === "tasks");

beforeEach(() => {
  resetFake();
  answerOnlySelectedColumns();
});

describe("readMustCardLinks", () => {
  it("says where each row's card sits, To do and Doing as open, from one read for every row", async () => {
    const earlier = row("arrears:t-4:2026-10-28");
    const rows = [NOTICE, REPORT, FINAL, earlier];
    scriptBoard();
    script("tasks", {
      data: [
        card("card-todo", NOTICE),
        card("card-doing", REPORT, { board_column_id: "c-doing" }),
        card("card-waiting", FINAL, { board_column_id: "c-waiting" }),
        card("card-done", earlier, inDone("2026-11-08T01:00:00Z")),
      ],
    });
    expect(await readMustCardLinks(rows)).toEqual(
      new Map([
        [NOTICE.id, { cardId: "card-todo", state: "open" }],
        [REPORT.id, { cardId: "card-doing", state: "open" }],
        [FINAL.id, { cardId: "card-waiting", state: "waiting" }],
        [earlier.id, { cardId: "card-done", state: "done" }],
      ]),
    );
    expect(taskReads()).toHaveLength(1);
    expect(taskReads()[0].filters).toEqual(
      expect.arrayContaining([["eq", "board_id", BOARD_ID], ["eq", "subject_type", "property:must"], ["in", "subject_id", rows.map(mustCardSubjectId)], ["is", "archived_at", null]]),
    );
  });

  it("never gives the next stage's row the last stage's card", async () => {
    scriptBoard();
    script("tasks", { data: [card("card-1", NOTICE)] });
    expect(await readMustCardLinks([{ ...NOTICE, stage: 2 }])).toEqual(new Map());
  });

  it("gives no card where there is no property board, and reads nothing for no rows or a rule being tried out", async () => {
    scriptNoBoard();
    expect(await readMustCardLinks([NOTICE])).toEqual(new Map());
    expect(taskReads()).toEqual([]);
    resetFake();
    expect(await readMustCardLinks([])).toEqual(new Map());
    expect(await readMustCardLinks([row("dispute:k-5", { shadow: true })])).toEqual(new Map());
    expect(calls).toEqual([]);
  });

  it("gives a must do its open card over a closed one, one set aside over one in Done, and of two in Done the later", async () => {
    scriptBoard();
    script("tasks", {
      data: [
        card("card-old", NOTICE, inDone("2026-11-03T01:00:00Z")),
        card("card-aside-old", NOTICE, ASIDE),
        card("card-open", NOTICE),
        card("card-last", REPORT, inDone("2026-11-09T01:00:00Z")),
        card("card-first", REPORT, inDone("2026-11-04T01:00:00Z")),
        card("card-final-done", FINAL, inDone("2026-11-09T01:00:00Z")),
        card("card-final-aside", FINAL, ASIDE),
      ],
    });
    expect(await readMustCardLinks([NOTICE, REPORT, FINAL])).toEqual(
      new Map([
        [NOTICE.id, { cardId: "card-open", state: "open" }],
        [REPORT.id, { cardId: "card-last", state: "done" }],
        // One set aside reads as open: its must do is, and the next sync sends it back.
        [FINAL.id, { cardId: "card-final-aside", state: "open" }],
      ]),
    );
  });

  it("counts a card in the Done column as done whatever its stored status says", async () => {
    scriptBoard();
    script("tasks", { data: [card("card-1", NOTICE, { board_column_id: "c-done" })] });
    expect((await readMustCardLinks([NOTICE])).get(NOTICE.id)?.state).toBe("done");
  });

  it("carries the pin a card took over, so its row can say so", async () => {
    const wasPinned = { card_id: "card-pin", by: "p-noor", by_name: "Noor", on: "2026-11-05T18:02:00+00:00" };
    scriptBoard();
    script("tasks", { data: [card("card-1", NOTICE, { metadata: { was_pinned: wasPinned } })] });
    expect((await readMustCardLinks([NOTICE])).get(NOTICE.id)).toEqual({ cardId: "card-1", state: "open", wasPinned });
  });

  it("raises a failed read rather than say no row has a card", async () => {
    scriptBoard();
    script("tasks", { error: { message: "timeout" } });
    await expect(readMustCardLinks([NOTICE])).rejects.toBeInstanceOf(ReadFailure);
  });
});
