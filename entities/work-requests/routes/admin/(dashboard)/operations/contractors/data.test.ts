import { beforeEach, describe, expect, it, vi } from "vitest";
import { calls, fakeSupabase, resetFake, script } from "@/kernel/data/testing/fake-company-os";

vi.mock("@/kernel/data/supabase", () => fakeSupabase());
const currentContractorRates = vi.fn(async (_ids: string[]) => ({ data: [{ team_member_id: "tm-1", comp_type: "hourly", amount_cents: 5000, currency: "usd" }], error: null }));
vi.mock("@/entities/finance", () => ({ currentContractorRates: (ids: string[]) => currentContractorRates(ids) }));

import { listContractors } from "./data";

const contractor = (id: string, start_date: string | null, over = {}) => ({
  id, person_id: `p-${id}`, status: "active", start_date, department_id: null, position_id: null, people: { display_name: `Name ${id}`, email: `${id}@example.test` }, ...over,
});

beforeEach(() => {
  resetFake();
  currentContractorRates.mockClear();
});

describe("listContractors", () => {
  it("lists every contractor from the longest engaged, with their title, and never asks for rates unasked", async () => {
    script("team_members", { data: [contractor("tm-3", null), contractor("tm-2", "2026-06-01"), contractor("tm-1", "2026-02-01", { department_id: "d-1", position_id: "pos-1" })] });
    script("positions", { data: [{ id: "pos-1", title: "Designer" }] });
    script("departments", { data: [{ id: "d-1", name: "Studio" }] });
    const { rows, error } = await listContractors(false);
    expect(error).toBeNull();
    expect(rows.map((r) => [r.id, r.position, r.department, r.hourly_rate_cents])).toEqual([["tm-1", "Designer", "Studio", null], ["tm-2", null, null, null], ["tm-3", null, null, null]]);
    // The rows go to the browser: the ids the names were found by stay here.
    expect(rows[0]).not.toHaveProperty("position_id");
    expect(calls[0].filters).toEqual([["eq", "employment_type", "contract"]]);
    expect(currentContractorRates).not.toHaveBeenCalled();
  });

  it("adds the rates for a reader cleared for pay", async () => {
    script("team_members", { data: [contractor("tm-1", "2026-02-01")] });
    expect((await listContractors(true)).rows[0]).toMatchObject({ hourly_rate_cents: 5000, currency: "usd" });
    expect(currentContractorRates).toHaveBeenCalledWith(["tm-1"]);
  });

  it("answers the error when the contractors cannot be read", async () => {
    script("team_members", { error: { message: "timeout" } });
    expect(await listContractors(true)).toEqual({ rows: [], error: "timeout" });
  });
});
