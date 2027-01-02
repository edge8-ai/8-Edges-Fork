import { beforeEach, describe, expect, it, vi } from "vitest";
import { builderFor, calls, resetFake, script } from "@/kernel/data/testing/fake-company-os";

vi.mock("@/kernel/data/supabase", () => ({
  companyOs: { from: (table: string) => builderFor(table) },
  companyOsUntyped: { from: (table: string) => builderFor(table) },
}));

import { memberIO } from "./member-links";

beforeEach(() => resetFake());

describe("the database's side of linking members", () => {
  it("offers only current team members, never a contact who shares an email", async () => {
    script("people", { data: [{ id: "p1", display_name: "Mika", preferred_name: null, full_name: null, email: "mika@example.com" }] });
    expect(await memberIO.team()).toEqual([{ id: "p1", email: "mika@example.com" }]);
    expect(calls[0].filters).toHaveLength(2);
    expect(calls[0].filters).toEqual(expect.arrayContaining([["eq", "is_team_member", true], ["is", "archived_at", null]]));
  });

  it("raises when the team cannot be read, rather than linking against nobody", async () => {
    script("people", { error: { message: "timeout" } });
    await expect(memberIO.team()).rejects.toThrow("timeout");
  });

  it("reads the present members with no person, and the people already spoken for", async () => {
    script("property_members", { data: [{ id: "m1", email: null }] }, { data: [{ person_id: "p2" }, { person_id: "p2" }] });
    expect(await memberIO.unlinked()).toEqual([{ id: "m1", email: null }]);
    expect(calls[0].filters).toEqual([["eq", "is_present", true], ["is", "person_id", null]]);
    expect(await memberIO.linkedPeople()).toEqual(new Set(["p2"]));
  });

  it("writes the person and nothing else, only where there is none, and says whether it did", async () => {
    script("property_members", { data: [{ id: "m1" }] }, { data: [] }, { error: { message: "timeout" } });
    expect(await memberIO.link("m1", "p1")).toBe(true);
    expect(calls[0].payloads[0]).toEqual({ person_id: "p1" });
    expect(calls[0].filters).toEqual([["eq", "id", "m1"], ["is", "person_id", null]]);
    expect(await memberIO.link("m1", "p1")).toBe(false);
    await expect(memberIO.link("m1", "p1")).rejects.toThrow("timeout");
  });
});
