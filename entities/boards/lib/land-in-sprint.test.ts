import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { calls, fakeSupabase, resetFake, script, tick, timeline } from "@/kernel/data/testing/fake-company-os";

// The sprint landing contract (A.41), tested once for its three callers: a
// card committed to a sprint, a closing sprint's rollover and an undo. What
// these pin is the order and the reporting: the target is a sprint on this
// board, one update moves every card and names the mover, the note and the
// kind the database copies into each card's history row (O2.162), and the
// audit row is written whenever the update persisted (BUG-5).

vi.mock("@/kernel/data/supabase", () => fakeSupabase());
const audited: { at: number; label: string }[] = [];
vi.mock("@/kernel/audit/audit", () => ({
  recordAuditMany: vi.fn(async () => {
    audited.push({ at: tick(), label: "audit" });
  }),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const { landInSprint } = await import("./land-in-sprint");
const { recordAuditMany } = await import("@/kernel/audit/audit");

const ACTOR = { label: "tester", personId: "person-1", isAdmin: true };
const STARTED = "2000-01-01";
const sprint = (id: string, over: Record<string, unknown> = {}) => ({ id, board_id: "board-1", name: `Sprint ${id}`, starts_on: STARTED, ...over });

const move = (over: Record<string, unknown> = {}) => ({
  taskIds: ["task-1"],
  actor: ACTOR,
  boardId: "board-1",
  to: "s-2",
  kind: "sprint_move" as const,
  logNote: null,
  refreshSlugs: ["board"],
  ...over,
});
const wrote = () => calls.some((c) => c.ops.includes("update") || c.ops.includes("insert"));

beforeEach(() => {
  resetFake();
  audited.length = 0;
});
afterEach(() => vi.clearAllMocks());

describe("landInSprint", () => {
  it("moves the card naming who moved it and why, then audits it, and writes no history row itself", async () => {
    script("sprints", { data: [sprint("s-1"), sprint("s-2")] });
    script("tasks", { error: null });
    expect(await landInSprint(move({ logNote: "committed in planning" }))).toEqual({ ok: true });
    const update = calls.find((c) => c.table === "tasks");
    expect(update?.payloads[0]).toEqual({ sprint_id: "s-2", stage_moved_by: "person-1", stage_move_note: "committed in planning", stage_move_kind: "sprint_move" });
    expect(update?.filters).toEqual([["in", "id", ["task-1"]]]);
    // The database writes the history row in the update's own transaction.
    expect(calls.some((c) => c.table === "task_stage_log")).toBe(false);
    expect(timeline(audited)).toEqual(["sprints:select", "tasks:update", "audit"]);
    expect(recordAuditMany).toHaveBeenCalledWith([{ table: "tasks", recordId: "task-1", operation: "update", actor: "tester", newData: { sprint_id: "s-2" } }]);
  });

  it("writes nothing more, and audits nothing, when the card update fails", async () => {
    script("sprints", { data: [sprint("s-1"), sprint("s-2")] });
    script("tasks", { error: { message: "write refused" } });
    expect(await landInSprint(move())).toEqual({ ok: false, error: "write refused" });
    expect(recordAuditMany).not.toHaveBeenCalled();
  });

  it("reads only the sprint it lands in, never the one it leaves", async () => {
    script("sprints", { data: [sprint("s-2")] });
    script("tasks", { error: null });
    expect(await landInSprint(move({ kind: "sprint_rollover" }))).toEqual({ ok: true });
    expect(calls.find((c) => c.table === "sprints")?.filters).toEqual([["in", "id", ["s-2"]]]);
  });

  it("rolls several cards over with one update that names the rollover for every card's history row", async () => {
    script("sprints", { data: [sprint("s-2")] });
    script("tasks", { error: null });
    const ids = ["task-1", "task-2", "task-3"];
    expect(await landInSprint(move({ taskIds: ids, kind: "sprint_rollover" }))).toEqual({ ok: true });
    expect(calls.filter((c) => c.table === "tasks")).toHaveLength(1);
    expect(calls.find((c) => c.table === "tasks")?.filters).toEqual([["in", "id", ids]]);
    expect(calls.find((c) => c.table === "tasks")?.payloads[0]).toEqual(expect.objectContaining({ sprint_id: "s-2", stage_move_kind: "sprint_rollover" }));
    expect(vi.mocked(recordAuditMany).mock.calls[0][0].map((a) => a.recordId)).toEqual(ids);
  });

  it("refuses a target sprint on another board, and writes nothing", async () => {
    script("sprints", { data: [sprint("s-1"), sprint("s-2", { board_id: "board-2" })] });
    expect(await landInSprint(move())).toEqual({ ok: false, error: "That sprint is not on this board." });
    expect(wrote()).toBe(false);
  });

  // W.202.3: the planning page read a past week back with its commit arrows
  // still live, and a card committed there was filed into a closed sprint.
  it("refuses a closed target sprint, and writes nothing", async () => {
    script("sprints", { data: [sprint("s-1"), sprint("s-2", { status: "closed" })] });
    expect(await landInSprint(move())).toEqual({ ok: false, error: "Sprint s-2 is closed. Pick an open sprint." });
    expect(wrote()).toBe(false);
  });

  it("refuses a target sprint that is gone", async () => {
    script("sprints", { data: [sprint("s-1")] });
    expect(await landInSprint(move())).toEqual({ ok: false, error: "That sprint is not on this board." });
    expect(wrote()).toBe(false);
  });

  it("refuses rather than guess when the sprints cannot be read", async () => {
    script("sprints", { error: { message: "read timeout" } });
    const r = await landInSprint(move());
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain("read timeout");
    expect(wrote()).toBe(false);
  });

  it("still checks the target when there is nothing to land, and writes nothing", async () => {
    script("sprints", { data: [sprint("s-2", { board_id: "board-2" })] });
    expect(await landInSprint(move({ taskIds: [], kind: "sprint_rollover" }))).toEqual({ ok: false, error: "That sprint is not on this board." });
    resetFake();
    script("sprints", { data: [sprint("s-2")] });
    expect(await landInSprint(move({ taskIds: [], kind: "sprint_rollover" }))).toEqual({ ok: true });
    expect(wrote()).toBe(false);
    expect(recordAuditMany).not.toHaveBeenCalled();
  });

  it("lands an exempt move into the backlog without reading any sprint", async () => {
    script("tasks", { error: null });
    expect(await landInSprint(move({ to: null, kind: "sprint_rollover" }))).toEqual({ ok: true });
    expect(calls.some((c) => c.table === "sprints")).toBe(false);
    expect(calls.find((c) => c.table === "tasks")?.payloads[0]).toEqual(expect.objectContaining({ sprint_id: null, stage_move_kind: "sprint_rollover" }));
  });
});

// W.207.1. The Finish sprints routine lands cards as the system: no person to
// record.
describe("landInSprint as the system (W.207.1)", () => {
  const SYSTEM = { label: "finish-sprints", personId: null, isAdmin: true };
  it("carries the cards as a rollover moved by nobody, with an audit row under the system's name", async () => {
    script("sprints", { data: [sprint("s-2")] });
    script("tasks", { error: null });
    expect(await landInSprint(move({ actor: SYSTEM, kind: "sprint_rollover" }))).toEqual({ ok: true });
    // No person moved the cards, so the database's history row names nobody.
    expect(calls.find((c) => c.table === "tasks")?.payloads[0]).toEqual({ sprint_id: "s-2", stage_moved_by: null, stage_move_note: null, stage_move_kind: "sprint_rollover" });
    expect(vi.mocked(recordAuditMany).mock.calls[0][0]).toEqual([{ table: "tasks", recordId: "task-1", operation: "update", actor: "finish-sprints", newData: { sprint_id: "s-2" } }]);
  });
});
