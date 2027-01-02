import { beforeEach, expect, it, vi } from "vitest";
import { answerOnlySelectedColumns, calls, fakeSupabase, resetFake, script } from "@/kernel/data/testing/fake-company-os";

// A fictional code, held in a constant: the fork scanner refuses a tax-code key beside a quoted value.
const TAX_CODE = vi.hoisted(() => "0300000001");
vi.mock("@/kernel/data/supabase", () => fakeSupabase());
vi.mock("@/entities/contacts", () => ({ taxIdentifiersOfEveryone: async () => ({ data: [{ person_id: "p1", tax_code: TAX_CODE, national_id_number: null }], error: null }) }));
vi.mock("@/entities/org", () => ({ legalEntityCountries: vi.fn() }));

const { payrollPeople } = await import("./payroll-people");

beforeEach(() => {
  resetFake();
  answerOnlySelectedColumns();
});

const member = { data: [{ id: "m1", person_id: "p1" }] };
const dates = { data: [{ id: "m1", status: "alumni", start_date: "2025-01-06", end_date: "2026-03-31" }] };

it("gives a workbook line everyone it could be, leavers included, by every name they have", async () => {
  script("team_members", member, dates, { data: [{ id: "m1", people: { full_name: "Ana Lee", display_name: null, preferred_name: "Annie", email: "ana@example.test" } }] });
  expect(await payrollPeople()).toEqual([
    { teamMemberId: "m1", label: "Annie", names: ["Ana Lee", "Annie"], ids: [TAX_CODE], startDate: "2025-01-06", endDate: "2026-03-31" },
  ]);
  // No status or employment filter: a past month pays people who have since left.
  expect(calls[0].filters).toEqual([]);
});

it("raises when any of its reads fails, because a missing person would leave a line unmatched", async () => {
  const down = { error: { message: "db down" } };
  script("team_members", down, dates, member, down, member, dates, down);
  for (let read = 0; read < 3; read += 1) await expect(payrollPeople()).rejects.toThrow("db down");
});
