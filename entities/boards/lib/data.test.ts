import { beforeEach, describe, expect, it, vi } from "vitest";
import { calls, fakeSupabase, resetFake, script } from "@/kernel/data/testing/fake-company-os";
import { listBoardManageOptions, listBoards } from "./data";

// A.52. The boards index counts each board's open and done cards from one tasks
// read. That read used to drop its error, so a failed read drew every board
// with zero open and zero done, which looks like an empty board rather than a
// broken page. A wrong count is a wrong answer, so the read raises.
vi.mock("@/kernel/data/supabase", () => fakeSupabase());

beforeEach(() => resetFake());

const board = (id: string) => ({
  id,
  name: id,
  slug: id,
  description: null,
  client_company_id: null,
  ai_program_id: null,
  owner_id: null,
  status: "active",
  sort_order: 0,
  metadata: {},
  archived_at: null,
});

describe("listBoards", () => {
  it("counts open and done cards per board from the tasks read", async () => {
    script("boards", { data: [board("b1")] });
    script("board_members", { data: [] });
    script("tasks", {
      data: [
        { board_id: "b1", status: "open" },
        { board_id: "b1", status: "done" },
        { board_id: "b1", status: "not_doing" },
      ],
    });
    script("sprints", { data: [] });

    const [b1] = await listBoards();

    expect(b1.open_count).toBe(1);
    expect(b1.done_count).toBe(1);
  });

  it("raises on a failed tasks read rather than answering zero for every board", async () => {
    script("boards", { data: [board("b1")] });
    script("board_members", { data: [] });
    script("tasks", { data: null, error: { message: "connection reset" } });
    script("sprints", { data: [] });

    await expect(listBoards()).rejects.toThrow(/tasks for the index counts: connection reset/);
  });
});

// The people a board's settings offer. Its failed read used to be dropped, so
// the picker said there was nobody on the team.
describe("listBoardManageOptions", () => {
  it("offers each person on the team once, by the name they go by, and no address", async () => {
    script("team_members", { data: [{ id: "m1", person_id: "p1" }, { id: "m2", person_id: "p1" }, { id: "m3", person_id: "p2" }] });
    script("people", { data: [{ id: "p1", full_name: "Test Two", email: "two@example.com" }, { id: "p2", display_name: "Test One", email: "one@example.com" }] });
    script("companies", { data: [] });
    script("ai_programs", { data: [] });

    const { team } = await listBoardManageOptions();

    expect(team).toEqual([{ id: "p2", name: "Test One" }, { id: "p1", name: "Test Two" }]);
    expect(calls.find((c) => c.table === "team_members")?.filters).toEqual([["in", "status", ["active", "on_leave", "notice", "pre_start"]]]);
    expect(calls.find((c) => c.table === "people")?.filters).toEqual([["in", "id", ["p1", "p2"]]]);
  });

  it("raises when the team cannot be read, rather than offering nobody", async () => {
    script("team_members", { error: { message: "connection reset" } });
    script("companies", { data: [] });
    script("ai_programs", { data: [] });

    await expect(listBoardManageOptions()).rejects.toThrow("connection reset");
  });
});
