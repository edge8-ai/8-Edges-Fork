import { beforeEach, describe, expect, it, vi } from "vitest";
import { ReadFailure } from "@/kernel/data/read";
import { builderFor, calls, resetFake, script } from "@/kernel/data/testing/fake-company-os";

vi.mock("@/kernel/data/supabase", () => ({ companyOsUntyped: { from: (t: string) => builderFor(t) } }));

import { readStale } from "./stale";

const tenancy = (owner: string | null) => ({ source_id: "t-1", unit_id: "unit-1", address_text: "1 Example St, Sampleton", item_date: "2026-08-03", days_late: 95, owner_id: owner });
const behind = (owner: string | null) => ({ record_id: "t-2", unit_id: "unit-2", address_text: "2 Example St, Sampleton", tenant_name: "Mika", amount: "4200", days_behind: 130, owner_member_id: owner });

beforeEach(() => resetFake());

describe("readStale", () => {
  it("asks only for one manager's own records that are past both limits", async () => {
    script("property_owner_items", { data: [tenancy("m-1")] });
    script("property_must_do", { data: [behind("m-1")] });

    const out = await readStale("m-1", false);

    expect(calls[0].filters).toEqual([["eq", "kind", "vacate"], ["gte", "days_late", 60], ["eq", "owner_id", "m-1"]]);
    expect(calls[1].filters).toEqual([["eq", "rule_key", "arrears"], ["is", "task_id", null], ["gte", "days_behind", 90], ["eq", "owner_member_id", "m-1"]]);
    expect(out.tenancies[0]).toMatchObject({ tenancyId: "t-1", daysSince: 95, ownerName: null });
    expect(out.arrears[0]).toMatchObject({ tenancyId: "t-2", amount: 4200, daysBehind: 130, ownerName: null });
    // Their own rows need no name.
    expect(calls).toHaveLength(2);
  });

  it("gives someone who covers everyone's, each with whose it is", async () => {
    script("property_owner_items", { data: [tenancy("m-9"), tenancy(null)] });
    script("property_must_do", { data: [behind("m-8"), behind("m-1")] });
    script("property_who", { data: [{ member_id: "m-9", name: "Noor" }] });

    const out = await readStale("m-1", true);

    expect(calls[0].filters).not.toContainEqual(["eq", "owner_id", "m-1"]);
    expect(out.tenancies.map((t) => t.ownerName)).toEqual(["Noor", "No manager"]);
    expect(out.arrears.map((a) => a.ownerName)).toEqual(["Another manager", null]);
  });

  it("raises when either read fails", async () => {
    script("property_owner_items", { data: [] });
    script("property_must_do", { error: { message: "boom" } });
    await expect(readStale("m-1", false)).rejects.toBeInstanceOf(ReadFailure);
  });
});
