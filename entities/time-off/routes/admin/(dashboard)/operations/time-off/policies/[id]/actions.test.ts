import { beforeEach, describe, expect, it, vi } from "vitest";
import { builderFor, calls, resetFake, script } from "@/kernel/data/testing/fake-company-os";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/kernel/data/supabase", () => ({ companyOs: { from: (table: string) => builderFor(table) } }));
const { asked, recordAudit } = vi.hoisted(() => ({ asked: [] as string[], recordAudit: vi.fn(async (_row: Record<string, unknown>) => {}) }));
vi.mock("@/kernel/identity/access-request", () => ({
  requirePermission: async (p: string) => (asked.push(p), { user: { email: "admin@example.test" } }),
}));
vi.mock("@/kernel/audit/audit", () => ({ recordAudit }));
vi.mock("@/kernel/audit/history-read", () => ({ listAuditFor: vi.fn() }));
// The entity's door also carries its screens; the actions need these three.
vi.mock("@/entities/time-off", async () => ({
  ...(await vi.importActual<object>("@/entities/time-off/lib/leave")),
  ...(await vi.importActual<object>("@/entities/time-off/lib/policy")),
  ...(await vi.importActual<object>("@/entities/time-off/lib/balances")),
}));

import { setPolicyAutoApprove } from "../actions";
import { reviewPolicy, savePolicy, type PolicyInput } from "./actions";

const row = (auto_approve: boolean) => ({
  id: "pol", name: "A policy", auto_approve, policy_text: null, year_basis: "calendar", accrual_cadence: "monthly",
  tiers: [{ fromYear: 1, hoursPerYear: 96 }], hours_per_day: 8, min_increment_hours: 4, carry_cap_hours: 8,
  bank_leave_types: ["vacation"], honour_imported_balance: false, counts_from: "probation_end", leave_types: [],
});
const INPUT: PolicyInput = {
  name: "A policy", yearBasis: "calendar", cadence: "monthly", hoursPerDay: 8, minIncrementHours: 4, carryCapHours: 16,
  bankLeaveTypes: ["vacation"], honourImportedBalance: false, countsFrom: "probation_end", policyText: "", tiers: [{ fromYear: 1, hoursPerYear: 96 }],
};
const writes = () => calls.filter((c) => c.ops.includes("update"));

function scriptBalances(over: { time_off?: { data: unknown; error?: { message: string } } } = {}) {
  const people = [{ id: "tm-1", leave_policy_id: "pol", probation_ends_on: "2025-01-10", start_date: "2025-01-10", people: null }];
  const leave = over.time_off ?? { data: [] };
  // The member list once, then three reads for each of the two balances.
  script("team_members", ...Array.from({ length: 7 }, () => ({ data: people })));
  script("time_off", leave, leave);
  script("leave_adjustments", { data: [] }, { data: [] });
  script("holidays", { data: [] }, { data: [] });
}

beforeEach(() => {
  resetFake();
  asked.length = 0;
  recordAudit.mockClear();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("a policy that approves itself", () => {
  it("is reviewed without anything being written", async () => {
    script("leave_policies", { data: row(true) }, { data: [row(true)] }, { data: [row(true)] });
    scriptBalances();
    const res = await reviewPolicy("pol", INPUT);
    expect(res).toMatchObject({ ok: true, review: { members: 1, changes: [{ label: "Carry-over cap" }] } });
    expect(asked).toEqual(["time-off.manage"]);
    expect(writes()).toEqual([]);
    expect(recordAudit).not.toHaveBeenCalled();
  });

  it("is saved and recorded, with who did it", async () => {
    script("leave_policies", { data: row(true) }, { data: [row(true)] }, { data: [row(true)] }, {});
    scriptBalances();
    expect(await savePolicy("pol", INPUT)).toEqual({ ok: true });
    expect(writes()[0].payloads[0]).toMatchObject({ carry_cap_hours: 16 });
    expect(recordAudit.mock.calls[0][0]).toMatchObject({
      table: "leave_policies", recordId: "pol", actor: "admin@example.test",
      context: { changes: [{ label: "Carry-over cap", from: "8 hours", to: "16 hours" }], members: 1 },
    });
  });

  it("is not saved when a balance cannot be read", async () => {
    script("leave_policies", { data: row(true) }, { data: [row(true)] }, { data: [row(true)] });
    scriptBalances({ time_off: { data: null, error: { message: "timeout" } } });
    expect(await savePolicy("pol", INPUT)).toMatchObject({ ok: false });
    expect(writes()).toEqual([]);
  });
});

describe("a policy a person decides", () => {
  // The fake throws on any read it was not given, so this also proves that no
  // balance is worked out on the way to the save.
  it("saves as it always has: no review, no record", async () => {
    script("leave_policies", { data: row(false) }, {});
    expect(await savePolicy("pol", INPUT)).toEqual({ ok: true });
    expect(writes()).toHaveLength(1);
    expect(recordAudit).not.toHaveBeenCalled();
  });
});

describe("the auto-approve switch", () => {
  it("is recorded in the policy's history", async () => {
    script("leave_policies", { data: row(true) }, {});
    expect(await setPolicyAutoApprove("pol", false)).toEqual({ ok: true });
    expect(recordAudit.mock.calls[0][0]).toMatchObject({
      recordId: "pol", actor: "admin@example.test",
      context: { changes: [{ label: "Approval", from: "auto-approved", to: "manual approval" }], balances_changed: 0 },
    });
  });
});
