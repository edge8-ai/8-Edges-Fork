import { beforeEach, describe, expect, it, vi } from "vitest";
import { calls, fakeSupabase, resetFake, script } from "@/kernel/data/testing/fake-company-os";

vi.mock("@/kernel/data/supabase", () => fakeSupabase());

import { countTeamMembers, isTeamOrder, teamMemberIdsPage } from "./lists";

const page = { statuses: ["active"], employment: "any", sort: "name", dir: "asc", page: 1, pageSize: 25 } as const;

beforeEach(() => resetFake());

describe("teamMemberIdsPage", () => {
  it("answers ids and how many there are, and no part of the record", async () => {
    script("team_members", { data: [{ id: "tm-1", people: { display_name: "Dana Pham" }, positions: { title: "Engineer" } }], count: 26 });
    expect(await teamMemberIdsPage(page)).toEqual({ rows: ["tm-1"], total: 26, page: 1, pageSize: 25, error: null });
    expect(calls[0].columns).toBe("id, people!person_id(display_name), positions!position_id(title)");
    expect(calls[0].filters).toEqual([["in", "status", ["active"]]]);
  });

  // A left join would list everybody and blank the names that do not match.
  it("joins the person inside a search, and only there", async () => {
    script("team_members", { data: [] });
    await teamMemberIdsPage({ ...page, search: "dana" });
    expect(calls[0].columns).toContain("people!person_id!inner(");
    expect(calls[0].filters).toContainEqual(["or", "display_name.ilike.%dana%,full_name.ilike.%dana%,preferred_name.ilike.%dana%", { referencedTable: "people" }]);
  });

  it("hands a failed read on", async () => {
    script("team_members", { error: { message: "timeout" } });
    expect(await teamMemberIdsPage(page)).toMatchObject({ rows: [], error: "timeout" });
  });
});

describe("countTeamMembers", () => {
  it.each([
    [{ statuses: "any", employment: "any" }, []],
    [{ statuses: "any", employment: "contractors" }, [["eq", "employment_type", "contract"]]],
    [{ statuses: ["alumni", "terminated"], employment: "any" }, [["in", "status", ["alumni", "terminated"]]]],
  ] as const)("counts %o", async (segment, filters) => {
    script("team_members", { count: 3 });
    expect(await countTeamMembers(segment)).toBe(3);
    expect(calls[0].filters).toEqual(filters);
  });
});

it("orders by a column the list offers and by nothing else", () => {
  expect(["name", "start_date", "termination_note", "toString", undefined].map((key) => isTeamOrder(key))).toEqual([true, true, false, false, false]);
});
