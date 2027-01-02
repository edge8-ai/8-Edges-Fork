import { expect, it, vi } from "vitest";
import { ReadFailure } from "@/kernel/data/read";

const names = vi.fn();
vi.mock("@/kernel/data/people", () => ({ peopleNamesWithEmail: (ids: unknown) => names(ids) }));
vi.mock("./goals", () => ({
  objectivesOfYear: async () => ({ data: [{ id: "o-1", level: "company" }], error: null }),
  everyKeyResult: async () => ({ data: [{ id: "kr-1", objective_id: "o-1", accountable_person_id: "p-1" }], error: null }),
}));
vi.mock("./key-result-measured", () => ({ getNeverMeasuredKeyResults: async () => new Set<string>() }));

import { getCompanyGoalTree } from "./goal-tree";

it("shows whose each key result is by their initials", async () => {
  names.mockResolvedValueOnce(new Map([["p-1", { id: "p-1", display_name: "Ana Silva" }]]));
  expect((await getCompanyGoalTree()).initialsById).toEqual({ "p-1": "AS" });
  expect(names).toHaveBeenCalledWith(["p-1"]);
});

// The error used to go unread, so nothing said why the initials were missing.
it("shows the goals without initials, and logs it, when the people cannot be read", async () => {
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});
  names.mockRejectedValueOnce(new ReadFailure("[people] names", "down"));
  const { tree, initialsById } = await getCompanyGoalTree();
  expect(tree.map((o) => o.krs.length)).toEqual([1]);
  expect(initialsById).toEqual({});
  expect(logged).toHaveBeenCalledWith(expect.stringContaining("[org/goals] accountable people"), expect.stringContaining("down"));
});
