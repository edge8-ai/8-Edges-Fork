import { beforeEach, expect, it, vi } from "vitest";
import { calls, fakeSupabase, resetFake, script } from "@/kernel/data/testing/fake-company-os";

vi.mock("@/kernel/data/supabase", () => fakeSupabase());

const { listActiveTeamMembers } = await import("./staff-assignments");

beforeEach(resetFake);

it("offers active members by name, contractors too, and sends no address", async () => {
  script("team_members", {
    data: [
      { id: "m1", people: { full_name: "Bo", email: "bo@example.test" } },
      { id: "m2", people: { full_name: "Ana", email: "ana@example.test" } },
    ],
  });
  expect(await listActiveTeamMembers()).toEqual([{ id: "m2", name: "Ana" }, { id: "m1", name: "Bo" }]);
  expect(calls[0].filters).toEqual([["in", "status", ["active"]]]);
});
