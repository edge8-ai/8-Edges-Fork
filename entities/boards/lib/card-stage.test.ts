import { readdirSync, readFileSync } from "node:fs";
import { expectedHere } from "@/scripts/fork-tree.mjs";
import { describe, expect, it } from "vitest";
import {
  CLOSED_STATUS_LIST,
  isClosed,
  isDone,
  isOpen,
  isSetAside,
  stageCountsByBoard,
  stageOfColumn,
  type ColumnFlags,
} from "./card-stage";
import { splitCardChildren } from "./workboard-children";
import { shapeCard, type CardShapeContext } from "./workboard-card-shape";
import { TASK_STATUSES, type BoardColumnRow, type TaskRow, type TaskStatus } from "./types";

// One table for the card's stage (A.42): what each predicate answers about
// every stored status. The database sets a top-level card's status from its
// column and refuses a write that contradicts it (ADR 0037), so the stored
// status is the stage every reader sees and no reader consults the column.

const PREDICATES: Record<TaskStatus, { open: boolean; done: boolean; setAside: boolean; closed: boolean }> = {
  open: { open: true, done: false, setAside: false, closed: false },
  done: { open: false, done: true, setAside: false, closed: true },
  not_doing: { open: false, done: false, setAside: true, closed: true },
};

// The three kinds of column a card can sit in. A card always sits in one of
// its board's columns (ADR 0037), so there is no row without a column.
const COLUMNS: Record<string, ColumnFlags> = {
  "an open column": { is_done: false, is_not_doing: false },
  "a done column": { is_done: true, is_not_doing: false },
  "a Not Doing column": { is_done: false, is_not_doing: true },
};

// Rows are [column, the status the database stores for a card there]: the
// only rows that can exist once the database holds every writer.
const TABLE = Object.entries(COLUMNS).map(([where, flags]) => [where, stageOfColumn(flags)] as const);

describe("a card's stage, stored status × predicate (A.42)", () => {
  it.each(TASK_STATUSES)("a card stored %s answers by its stored status", (stored) => {
    const card = { status: stored };
    expect({ open: isOpen(card), done: isDone(card), setAside: isSetAside(card), closed: isClosed(card) }).toEqual(PREDICATES[stored]);
  });

  it("gives every column the status the database sets there: the mirror of its rule (ADR 0037)", () => {
    expect(stageOfColumn({ is_done: false, is_not_doing: false })).toBe("open");
    expect(stageOfColumn({ is_done: false })).toBe("open");
    expect(stageOfColumn({ is_done: true, is_not_doing: false })).toBe("done");
    expect(stageOfColumn({ is_done: false, is_not_doing: true })).toBe("not_doing");
  });

  it("answers no stage for a status it does not know, and closed for neither", () => {
    for (const card of [{ status: "archived" }, { status: null }, {}]) {
      expect([isOpen(card), isDone(card), isSetAside(card), isClosed(card)]).toEqual([false, false, false, false]);
    }
  });

  it("names both closed stages in the server filter's list", () => {
    expect(CLOSED_STATUS_LIST).toBe("(done,not_doing)");
  });
});

// stageOfColumn is a mirror of the stage trigger, not the rule (ADR 0037). The
// rule lives in the newest migration that defines tasks_column_sets_stage, so
// this reads that definition, works out its CASE for every pair of column
// flags, and asks stageOfColumn the same question. A change to either side
// alone fails here, before bearCard or landCard writes a stage the database
// would refuse or overwrite.
describe("stageOfColumn mirrors the stage trigger (ADR 0037)", () => {
  // The public fork carries no migrations, so there is no trigger to read there.
  it.skipIf(!expectedHere(".", "supabase/migrations"))("gives every pair of column flags the stage the trigger sets", () => {
    const dir = new URL("../../../supabase/migrations/", import.meta.url);
    const defines = /create or replace function company_os\.tasks_column_sets_stage\(\)[\s\S]*?\$\$([\s\S]*?)\$\$/i;
    const definitions = readdirSync(dir)
      .filter((f) => f.endsWith(".sql"))
      .sort()
      .map((f) => defines.exec(readFileSync(new URL(f, dir), "utf8"))?.[1])
      .filter((body): body is string => body !== undefined);
    expect(definitions.length, "a migration that defines tasks_column_sets_stage").toBeGreaterThan(0);
    const newest = definitions[definitions.length - 1];

    const rule = /column_stage\s*:=\s*case\s+([\s\S]*?)\s+end\s*;/i.exec(newest);
    expect(rule, "the trigger's column_stage CASE").not.toBeNull();
    const branches = [...rule![1].matchAll(/when\s+(\w+)\s+then\s+'(\w+)'/gi)].map(([, flag, stage]) => ({ flag, stage }));
    const otherwise = /\belse\s+'(\w+)'/i.exec(rule![1])?.[1];
    // The trigger's local names for the column's two flags. A branch on any
    // other name is a new stage, which this mirror has to learn first.
    const FLAG: Record<string, keyof ColumnFlags> = { column_done: "is_done", column_not_doing: "is_not_doing" };
    expect(branches.map((b) => b.flag).filter((f) => !(f in FLAG)), "branches on a flag the mirror does not know").toEqual([]);
    expect(branches.length, "the CASE's when branches").toBeGreaterThan(0);
    const triggerStage = (flags: ColumnFlags) => branches.find((b) => flags[FLAG[b.flag]])?.stage ?? otherwise;

    for (const is_done of [false, true]) {
      for (const is_not_doing of [false, true]) {
        const flags = { is_done, is_not_doing };
        expect(stageOfColumn(flags), JSON.stringify(flags)).toBe(triggerStage(flags));
      }
    }
  });
});

// The board index (listBoards in data.ts) counts with stageCountsByBoard and
// the Workboard shows each card through shapeCard. Before A.42 the index read
// the stored status and the Workboard the lane, so the two disagreed on a row
// written from outside the app. Both now read the stored status, which the
// database keeps in step with the column (ADR 0037), and every row of the
// table goes through both here.
describe("the board index and the Workboard count a card the same way (A.42)", () => {
  const columnRow = (id: string, flags: ColumnFlags): BoardColumnRow =>
    ({ id, board_id: "b1", name: id, position: 0, is_done: flags.is_done, is_not_doing: !!flags.is_not_doing, wip_limit: null }) as BoardColumnRow;
  const columnById = new Map(Object.entries(COLUMNS).map(([where, flags]) => [where, columnRow(where, flags)]));
  const ctx: CardShapeContext = {
    columnById,
    nameById: new Map(),
    subjectLabel: new Map(),
    children: splitCardChildren([]),
    cardTitle: new Map(),
    commentsByTask: new Map(),
    commentsFailed: false,
    lastMove: new Map(),
    firstLane: "an open column",
    clientSafe: false,
  };
  const task = (stored: TaskStatus, where: string) =>
    ({ id: `${stored}-${where}`, board_id: "b1", board_column_id: where, status: stored, created_at: "2026-10-01T00:00:00Z" }) as unknown as TaskRow;

  it.each(TABLE)("a card in %s, stored %s", (where, stored) => {
    const shown = shapeCard(task(stored, where), ctx);
    expect(shown.status).toBe(stored);
    const index = stageCountsByBoard([{ board_id: "b1", status: stored }]).get("b1") ?? { open: 0, done: 0 };
    expect(index).toEqual({ open: isOpen(shown) ? 1 : 0, done: isDone(shown) ? 1 : 0 });
  });

  it("totals a board's rows, leaving set-aside cards out of both numbers", () => {
    const rows = TABLE.map(([, stored]) => ({ board_id: "b1", status: stored }));
    const shown = TABLE.map(([where, stored]) => shapeCard(task(stored, where), ctx));
    expect(stageCountsByBoard(rows).get("b1")).toEqual({
      open: shown.filter((c) => isOpen(c)).length,
      done: shown.filter((c) => isDone(c)).length,
    });
    expect(stageCountsByBoard(rows).get("b1")).toEqual({ open: 1, done: 1 });
  });

  it("keeps each board's numbers apart and leaves out a board with only set-aside cards", () => {
    const counts = stageCountsByBoard([
      { board_id: "b1", status: "open" },
      { board_id: "b2", status: "done" },
      { board_id: "b3", status: "not_doing" },
    ]);
    expect([...counts.entries()]).toEqual([
      ["b1", { open: 1, done: 0 }],
      ["b2", { open: 0, done: 1 }],
    ]);
  });
});
