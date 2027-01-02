import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { builderFor, resetFake, script } from "@/kernel/data/testing/fake-company-os";

vi.mock("@/kernel/data/supabase", () => ({ companyOs: { from: (table: string) => builderFor(table) } }));
const { recordAudit, listAuditFor } = vi.hoisted(() => ({ recordAudit: vi.fn(async (_row: Record<string, unknown>) => {}), listAuditFor: vi.fn() }));
vi.mock("@/kernel/audit/audit", () => ({ recordAudit }));
vi.mock("@/kernel/audit/history-read", () => ({ listAuditFor }));

import { toPolicySummary, type LeavePolicySummary } from "./policy";
import { listPolicyEdits, policyChanges, recordPolicyEdit, reviewPolicyEdit } from "./policy-edit";

// O1.175. The review says whose balance an edit moves before it is saved, so
// anybody it cannot read has to stop it rather than drop out of it.
const ROW = {
  id: "pol", name: "A policy", auto_approve: true, policy_text: "Twelve days.", year_basis: "calendar", accrual_cadence: "monthly",
  tiers: [{ fromYear: 1, hoursPerYear: 96 }], hours_per_day: 8, min_increment_hours: 4, carry_cap_hours: 8,
  bank_leave_types: ["vacation", "sick"], honour_imported_balance: false, counts_from: "probation_end", leave_types: [],
};
const POLICY = toPolicySummary(ROW);
const withRules = (over: Partial<LeavePolicySummary["accrual"]>): LeavePolicySummary => ({ ...POLICY, accrual: { ...POLICY.accrual, ...over } });

const member = (id: string, name: string, probation_ends_on: string) => ({
  id, leave_policy_id: "pol", probation_ends_on, start_date: probation_ends_on, people: { full_name: name, display_name: name },
});
const MEMBERS = [member("tm-long", "Ana Long", "2025-01-10"), member("tm-new", "Cy New", "2026-12-01"), member("tm-recent", "Bo Recent", "2026-08-10")];
const TAKEN = { team_member_id: "tm-recent", start_date: "2026-11-02", end_date: "2026-11-02", is_half_day: false, status: "approved", leave_type: "vacation", hours: null, days: 1 };
const down = { data: null, error: { message: "timeout" } };

// The member list once, then the balance reads twice: as stored, and as edited.
// Each balance asks for the members' policies, probation ends and start dates apart.
function scriptReads(balanceMembers: unknown[] = MEMBERS) {
  script("team_members", { data: MEMBERS }, ...Array.from({ length: 6 }, () => ({ data: balanceMembers })));
  script("leave_policies", { data: [ROW] }, { data: [ROW] });
  script("time_off", { data: [TAKEN] }, { data: [TAKEN] });
  script("leave_adjustments", { data: [] }, { data: [] });
  script("holidays", { data: [] }, { data: [] });
}

beforeEach(() => {
  resetFake();
  recordAudit.mockClear();
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-30T05:00:00Z") });
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => vi.useRealTimers());

describe("reviewPolicyEdit", () => {
  it("lists whose balance moves, and who only loses a different amount later", async () => {
    scriptReads();
    const review = await reviewPolicyEdit(POLICY, withRules({ carryCapHours: 16 }));
    expect(review).toEqual({
      changes: [{ label: "Carry-over cap", from: "8 hours", to: "16 hours" }],
      moves: [
        { id: "tm-long", name: "Ana Long", before: 12, after: 13, lostBefore: 12, lostAfter: 12 },
        { id: "tm-recent", name: "Bo Recent", before: 3, after: 3, lostBefore: 3, lostAfter: 2 },
      ],
      moved: 1,
      members: 3,
      lostLabel: "Lost on 1 January",
    });
  });

  it("shows what taking the cap away gives back from past years", async () => {
    scriptReads();
    const review = await reviewPolicyEdit(POLICY, withRules({ carryCapHours: null }));
    expect(review.changes[0].to).toBe("no limit");
    expect(review.moves[0]).toMatchObject({ before: 12, after: 23, lostAfter: 0 });
  });

  it("moves nobody when only the text changes", async () => {
    scriptReads();
    const review = await reviewPolicyEdit(POLICY, { ...POLICY, policyText: "Fourteen days." });
    expect(review).toMatchObject({ changes: [{ label: "Policy text", from: null, to: "edited" }], moves: [], moved: 0 });
  });

  it("raises when the member list cannot be read", async () => {
    script("team_members", down);
    await expect(reviewPolicyEdit(POLICY, POLICY)).rejects.toThrow("timeout");
  });

  it("raises when a member is missing from the balances", async () => {
    scriptReads(MEMBERS.slice(1));
    await expect(reviewPolicyEdit(POLICY, POLICY)).rejects.toThrow("could not be read");
  });
});

describe("policyChanges", () => {
  it("says nothing for the same policy, whatever order its types are ticked in", () => {
    expect(policyChanges(POLICY, withRules({ bankLeaveTypes: ["sick", "vacation"] }))).toEqual([]);
  });

  it("words an entitlement in days", () => {
    const after = withRules({ tiers: [{ fromYear: 1, hoursPerYear: 112 }, { fromYear: 6, hoursPerYear: 120 }] });
    expect(policyChanges(POLICY, after)).toEqual([{ label: "Entitlement", from: "12 days from year 1", to: "14 days from year 1, 15 days from year 6" }]);
  });
});

describe("the edit record", () => {
  const changes = [{ label: "Carry-over cap", from: "8 hours", to: "16 hours" }];

  it("keeps both versions and a count, and names nobody whose balance moved", async () => {
    const after = withRules({ carryCapHours: 16 });
    await recordPolicyEdit({ before: POLICY, after, changes, moved: 1, members: 3, actor: "admin@example.test" });
    expect(recordAudit).toHaveBeenCalledWith({
      table: "leave_policies", recordId: "pol", operation: "update", actor: "admin@example.test",
      oldData: POLICY, newData: after, context: { changes, balances_changed: 1, members: 3 },
    });
  });

  it("reads back who, what and how many", async () => {
    const entry = (id: string, context: unknown) => ({ id, at: "2026-12-31T02:12:00Z", operation: "update", actor: "Ana Admin", context });
    listAuditFor.mockResolvedValue({
      hasMore: false,
      entries: [entry("1", { changes, balances_changed: 1, members: 3 }), entry("2", { changes, balances_changed: 0, members: null }), entry("3", {})],
    });
    const { edits } = await listPolicyEdits("pol");
    expect(edits.map((e) => [e.who, e.changes.length, e.balances])).toEqual([["Ana Admin", 1, "1 of 3"], ["Ana Admin", 1, "None"], ["Ana Admin", 0, "—"]]);
  });
});
