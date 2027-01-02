import { beforeEach, expect, it, vi } from "vitest";
import { calls, fakeSupabase, resetFake, script } from "@/kernel/data/testing/fake-company-os";

vi.mock("@/kernel/data/supabase", () => fakeSupabase());
const currentBillableRate = vi.fn(async (_id: string) => ({ data: { amount_cents: 9000 }, error: null }));
vi.mock("@/entities/finance", () => ({ currentBillableRate: (id: string) => currentBillableRate(id) }));

import { billableRateCents } from "./billable-rate";

beforeEach(() => {
  resetFake();
  currentBillableRate.mockClear();
});

it("reads the rate of the person's team record", async () => {
  script("team_members", { data: [{ id: "tm-1", person_id: "p-1" }] });
  expect(await billableRateCents("p-1")).toBe(9000);
  expect(calls[0].filters).toEqual([["in", "person_id", ["p-1"]]]);
  expect(currentBillableRate).toHaveBeenCalledWith("tm-1");
});

// Billing the client on either of two records would be a guess.
it.each([
  ["no team record", { data: [] }],
  ["two team records", { data: [{ id: "tm-1", person_id: "p-1" }, { id: "tm-2", person_id: "p-1" }] }],
  ["a record that could not be read", { error: { message: "timeout" } }],
])("answers no rate for %s", async (_what, answer) => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  script("team_members", answer);
  expect(await billableRateCents("p-1")).toBeNull();
  expect(currentBillableRate).not.toHaveBeenCalled();
});
