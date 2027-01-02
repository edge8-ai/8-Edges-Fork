import { beforeEach, expect, it, vi } from "vitest";
import { builderFor, calls, resetFake, script } from "@/kernel/data/testing/fake-company-os";

vi.mock("@/kernel/data/supabase", () => {
  const companyOs = { from: (table: string) => builderFor(table) };
  return { companyOs, companyOsUntyped: companyOs };
});

const { getInterviewerOptions } = await import("./loop");

beforeEach(resetFake);

it("offers each person on the team or about to join once, by name, and no address", async () => {
  script("team_members", { data: [{ id: "m1", person_id: "p1" }, { id: "m2", person_id: "p1" }, { id: "m3", person_id: "p2" }] });
  script("people", { data: [{ id: "p1", full_name: "Bo", email: "bo@example.test" }, { id: "p2", full_name: "Ana", email: "ana@example.test" }] });
  expect(await getInterviewerOptions()).toEqual([{ personId: "p2", name: "Ana" }, { personId: "p1", name: "Bo" }]);
  expect(calls[0].filters).toEqual([["in", "status", ["active", "on_leave", "notice", "pre_start"]]]);
});
