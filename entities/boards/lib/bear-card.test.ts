import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { calls, fakeSupabase, resetFake, script } from "@/kernel/data/testing/fake-company-os";

// The birth contract (A.53). bearCard reads the column once, derives what the
// card is from it, inserts the row and then owes the card what any arrival
// owes (landing-effects.ts): the audit row and the landing event, in that
// order. The create row of the stage log and, for a card born in Done, the
// completion event are the database's (O2.161, O2.162): the insert names the
// maker and the note they need. The scripted `tasks` order is the order
// bearCard asks: endPosition's fallback read, the insert.

vi.mock("@/kernel/data/supabase", () => fakeSupabase());
const sequence: string[] = [];
vi.mock("@/kernel/audit/audit", () => ({ recordAudit: vi.fn(async () => void sequence.push("audit")) }));
const published: [string, Record<string, unknown>][] = [];
vi.mock("@/kernel/events", () => ({
  publish: async (name: string, payload: Record<string, unknown>) => {
    sequence.push(name);
    published.push([name, payload]);
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const { bearCard } = await import("./bear-card");
const { recordAudit } = await import("@/kernel/audit/audit");

const ACTOR = { label: "tester", personId: "person-1", isAdmin: false };
const column = (flags: { is_done: boolean; is_not_doing?: boolean }) => ({
  data: { id: "col-1", is_not_doing: false, ...flags, boards: { slug: "delivery" } },
});
const birth = (over: Record<string, unknown> = {}) => ({
  card: { board_id: "board-1", board_column_id: "col-1", title: "Write the spec", assignee_id: "person-2", subject_type: null, subject_id: null, ...over },
  actor: ACTOR,
});
const inserted = () => calls.find((c) => c.table === "tasks" && c.ops[0] === "insert")?.payloads[0] as Record<string, unknown>;

beforeEach(() => {
  resetFake();
  sequence.length = 0;
  published.length = 0;
});
afterEach(() => vi.clearAllMocks());

describe("bearCard", () => {
  it.each([
    {
      name: "an open column, with a sprint",
      flags: { is_done: false },
      sprint: "sprint-1",
      status: "open",
      completes: false,
    },
    {
      name: "an open column, with no sprint",
      flags: { is_done: false },
      sprint: undefined,
      status: "open",
      completes: false,
    },
    {
      name: "a Done column",
      flags: { is_done: true },
      sprint: "sprint-1",
      status: "done",
      completes: true,
    },
    {
      name: "a Not Doing column, which closes the card without finishing it",
      flags: { is_done: false, is_not_doing: true },
      sprint: undefined,
      status: "not_doing",
      completes: false,
    },
  ])("bears a card into $name", async ({ flags, sprint, status, completes }) => {
    script("board_columns", column(flags));
    script("tasks", { data: null }, { data: { id: "task-new" } });

    expect(await bearCard(birth(sprint ? { sprint_id: sprint } : {}))).toEqual({ ok: true, id: "task-new", completed: completes });

    // The column decides the status and the completion date, the database the
    // position, and the actor is who made it.
    const row = inserted();
    expect(row).toMatchObject({ board_id: "board-1", board_column_id: "col-1", status, position: 1, created_by: "person-1" });
    expect(row.completed_at === null).toBe(!completes);
    // The column is read on the card's own board, so another board's column is refused.
    expect(calls.find((c) => c.table === "board_columns")?.filters).toEqual([
      ["eq", "id", "col-1"],
      ["eq", "board_id", "board-1"],
    ]);

    // The create row starts the card's age. The database writes it from the
    // insert, so the insert names who made the card, and nothing else is written.
    expect(row).toMatchObject({ stage_moved_by: "person-1", stage_move_note: null });
    expect(calls.some((c) => c.table === "task_stage_log")).toBe(false);
    expect(vi.mocked(recordAudit).mock.calls[0][0]).toMatchObject({ table: "tasks", recordId: "task-new", operation: "insert", actor: "tester" });

    // A birth in Done is a completion, but the database announces it through
    // the outbox (O2.161); from here every birth states the landing only, so
    // the completion is never delivered twice.
    expect(sequence).toEqual(["audit", "board.card.landed"]);
    const landed = published.find(([n]) => n === "board.card.landed")?.[1];
    expect(landed).toMatchObject({ taskId: "task-new", boardSlug: "delivery", status, title: "Write the spec", assigneeId: "person-2", actorPersonId: "person-1" });
  });

  it("dates a card born finished by when the caller says it finished", async () => {
    script("board_columns", column({ is_done: true }));
    script("tasks", { data: null }, { data: { id: "task-new" } });
    await bearCard({ ...birth(), completedAt: "2026-09-23T10:00:00Z" });
    expect(inserted().completed_at).toBe("2026-09-23T10:00:00Z");
  });

  it("carries the spark a card was picked up from on its landing event", async () => {
    script("board_columns", column({ is_done: true }));
    script("tasks", { data: null }, { data: { id: "task-new" } });
    await bearCard(birth({ metadata: { idea_id: "idea-1" } }));
    expect(published.find(([n]) => n === "board.card.landed")?.[1]).toMatchObject({ ideaId: "idea-1" });
  });

  it("names the caller's note on the insert, for the database's create row", async () => {
    script("board_columns", column({ is_done: false }));
    script("tasks", { data: null }, { data: { id: "task-new" } });
    await bearCard({ ...birth(), logNote: "from the meeting" });
    expect(inserted()).toMatchObject({ stage_moved_by: "person-1", stage_move_note: "from the meeting" });
  });

  it("refuses a column that is not on the card's board, and writes nothing", async () => {
    script("board_columns", { data: null });
    expect(await bearCard(birth())).toEqual({ ok: false, error: "That column is not on this board." });
    expect(calls.some((c) => c.table === "tasks")).toBe(false);
  });

  it("says why the column could not be read rather than calling it missing", async () => {
    script("board_columns", { error: { message: "read timeout" } });
    expect(await bearCard(birth())).toEqual({ ok: false, error: "read timeout" });
  });

  it("hands back the database's code on a refused insert, and owes the card nothing", async () => {
    script("board_columns", column({ is_done: false }));
    script("tasks", { data: null }, { error: { message: "duplicate key", code: "23505" } as { message: string } });
    expect(await bearCard(birth())).toEqual({ ok: false, error: "duplicate key", code: "23505" });
    expect(recordAudit).not.toHaveBeenCalled();
    expect(published).toEqual([]);
  });
});
