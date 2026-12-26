import { beforeEach, describe, expect, it, vi } from "vitest";
import { ReadFailure } from "@/kernel/data/read";
import { answerOnlySelectedColumns, builderFor, calls, resetFake, script } from "@/kernel/data/testing/fake-company-os";
import { BOARD_ID, scriptBoard, scriptNoBoard } from "./__fixtures__/board";

vi.mock("@/kernel/data/supabase", () => ({ companyOs: { from: (t: string) => builderFor(t) } }));
vi.mock("@/entities/boards", async () => vi.importActual<typeof import("@/entities/boards/lib/board-directory")>("@/entities/boards/lib/board-directory"));

import { cardBoard, columnIdOf } from "./card-board";

beforeEach(() => {
  resetFake();
  answerOnlySelectedColumns();
});

describe("cardBoard", () => {
  it("is the live board its metadata marks, with the columns a card moves between", async () => {
    scriptBoard();
    expect(await cardBoard()).toEqual({ id: BOARD_ID, todoColumnId: "c-todo", doneColumnId: "c-done", waitingColumnId: "c-waiting", mustCards: "write" });
    expect(calls[1].filters).toEqual([["eq", "board_id", BOARD_ID]]);
  });

  it("only reports must-do cards until the board says to write them", async () => {
    scriptBoard({ metadata: { property_board: true } });
    expect((await cardBoard())?.mustCards).toBe("report");
    scriptBoard({ metadata: { property_board: true, property_must_cards: "yes" } });
    expect((await cardBoard())?.mustCards).toBe("report");
  });

  it("is null when no board is marked, and reads no columns", async () => {
    scriptNoBoard();
    expect(await cardBoard()).toBeNull();
    expect(calls.map((c) => c.table)).toEqual(["boards"]);
  });

  it("puts what waits in To do on a board with no Waiting column", async () => {
    scriptBoard({ waiting: false });
    const board = await cardBoard();
    expect(board?.waitingColumnId).toBeNull();
    expect(board && columnIdOf(board, "waiting")).toBe("c-todo");
    scriptBoard();
    const whole = await cardBoard();
    expect(whole && [columnIdOf(whole, "waiting"), columnIdOf(whole, "todo")]).toEqual(["c-waiting", "c-todo"]);
  });

  it("raises on a marked board that cannot hold a card, and on a failed read, so neither reads as no board", async () => {
    script("boards", { data: [{ id: BOARD_ID, metadata: { property_board: true } }] });
    script("board_columns", { data: [{ id: "c-todo", name: "To do", position: 1, is_done: false, is_not_doing: false }] });
    await expect(cardBoard()).rejects.toThrow("needs an open column and a Done column");
    script("boards", { error: { message: "timeout" } });
    await expect(cardBoard()).rejects.toBeInstanceOf(ReadFailure);
  });
});
