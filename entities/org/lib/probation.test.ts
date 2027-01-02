import { beforeEach, describe, expect, it, vi } from "vitest";
import { calls, fakeSupabase, resetFake, script } from "@/kernel/data/testing/fake-company-os";

// The probation list feeds the Onboarding page's "Probation decisions", the
// admin home and the assistant's talent and manager tools. A contractor has no
// probation to decide, so the read leaves them out (18 Dec 2026).
vi.mock("@/kernel/data/supabase", () => fakeSupabase());

const { getProbationRows } = await import("./probation");

beforeEach(() => resetFake());

describe("getProbationRows", () => {
  it("reads employees on probation, never contractors", async () => {
    script("team_members", { data: [] });
    await getProbationRows("2026-12-18");
    const read = calls.find((c) => c.table === "team_members")!;
    expect(read.filters).toContainEqual(["eq", "employment_stage", "probation"]);
    expect(read.filters).toContainEqual(["neq", "employment_type", "contract"]);
    expect(read.filters).toContainEqual(["in", "status", ["active", "pre_start", "on_leave"]]);
  });

  const ana = { id: "tm-1", person_id: "p-1", manager_id: "tm-9", start_date: "2026-11-01", probation_ends_on: "2026-12-28", department_id: "d-1", position_id: "pos-1", people: { display_name: "Ana Silva" } };

  it("names the title, the department and the manager, and hands on none of the ids they were found by", async () => {
    script("team_members", { data: [ana] }, { data: [{ id: "tm-9", people: { display_name: "Lee Park", email: "lee@example.com" } }] });
    script("positions", { data: [{ id: "pos-1", title: "Engineer" }] });
    script("departments", { data: [{ id: "d-1", name: "Delivery" }] });
    expect(await getProbationRows("2026-12-18")).toEqual([
      {
        teamMemberId: "tm-1", personId: "p-1", name: "Ana Silva", position: "Engineer", department: "Delivery", startDate: "2026-11-01",
        endsOn: "2026-12-28", daysLeft: 10, managerName: "Lee Park", managerEmail: "lee@example.com",
      },
    ]);
  });

  it("still lists a probation when the names beside it cannot be read", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    script("team_members", { data: [ana] }, { error: { message: "down" } });
    script("positions", { error: { message: "down" } });
    script("departments", { error: { message: "down" } });
    expect(await getProbationRows("2026-12-18")).toMatchObject([{ name: "Ana Silva", position: null, department: null, managerName: null }]);
  });
});
