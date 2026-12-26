// The column a routine's stage words land in: Done and Not Doing by their
// flags, "Doing" by name, every other open column To do.
import { describe, expect, it, vi } from "vitest";

vi.mock("@/kernel/data/supabase", () => ({ companyOs: {}, companyOsUntyped: {} }));

const { columnForStage, stageOfNamedColumn } = await import("./person-cards");

const col = (id: string, name: string, position: number, flags: { is_done?: boolean; is_not_doing?: boolean } = {}) => ({
  id,
  board_id: "b",
  name,
  position,
  is_done: flags.is_done ?? false,
  is_not_doing: flags.is_not_doing ?? false,
});

const COLUMNS = [col("todo", "To do", 0), col("doing", "Doing", 1), col("waiting", "Waiting", 2), col("done", "Done", 3, { is_done: true }), col("nd", "Not Doing", 4, { is_not_doing: true })];

describe("stageOfNamedColumn", () => {
  it("reads the default columns", () => {
    expect(COLUMNS.map(stageOfNamedColumn)).toEqual(["todo", "doing", "todo", "done", "not_doing"]);
  });
  it("treats In progress as Doing", () => {
    expect(stageOfNamedColumn(col("x", " in progress ", 0))).toBe("doing");
  });
});

describe("columnForStage", () => {
  it("picks the first column for a stage on that board", () => {
    expect(columnForStage(COLUMNS, "b", "todo")?.id).toBe("todo");
    expect(columnForStage(COLUMNS, "b", "doing")?.id).toBe("doing");
    expect(columnForStage(COLUMNS, "b", "done")?.id).toBe("done");
    expect(columnForStage(COLUMNS, "other", "done")).toBeNull();
  });
});
