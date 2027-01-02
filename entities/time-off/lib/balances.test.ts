import { beforeEach, describe, expect, it, vi } from "vitest";
import { builderFor, resetFake, script, type Scripted } from "@/kernel/data/testing/fake-company-os";

vi.mock("@/kernel/data/supabase", () => ({ companyOs: { from: (table: string) => builderFor(table) } }));

import { getMemberLeave } from "./balances";

// O1.173. A failed read of somebody's leave used to count as "no leave taken".
// That now raises for a policy that approves itself, and stays as it was for a
// policy a person decides and for the client portal, whoever it lists.
const policy = (auto_approve: boolean) => ({
  id: "pol", name: "A policy", auto_approve, policy_text: null, year_basis: "calendar", accrual_cadence: "monthly",
  tiers: [{ fromYear: 1, hoursPerYear: 96 }], hours_per_day: 8, min_increment_hours: 4, carry_cap_hours: 8,
  bank_leave_types: ["vacation"], honour_imported_balance: false, counts_from: "probation_end", leave_types: [],
});
const TAKEN = { team_member_id: "tm-1", start_date: "2026-11-02", end_date: "2026-11-02", is_half_day: false, status: "approved", leave_type: "vacation", hours: null, days: 1 };
const down = { data: null, error: { message: "timeout" } };

function scriptLeave(auto: boolean, over: { time_off?: Scripted; leave_adjustments?: Scripted; holidays?: Scripted } = {}) {
  // The policy they are on, when probation ends and when they started, each its own read.
  const member = { data: [{ id: "tm-1", leave_policy_id: "pol", probation_ends_on: "2026-08-10", start_date: "2026-06-10" }] };
  script("team_members", member, member, member);
  script("leave_policies", { data: [policy(auto)] });
  script("time_off", over.time_off ?? { data: [TAKEN] });
  script("leave_adjustments", over.leave_adjustments ?? { data: [] });
  script("holidays", over.holidays ?? { data: [] });
}
const AS_OF = "2026-12-30";
const read = async (opts?: { clientView: boolean }) => (await getMemberLeave(["tm-1"], AS_OF, opts)).get("tm-1")?.balance;

beforeEach(() => {
  resetFake();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("getMemberLeave on a policy that approves itself", () => {
  it("computes the balance, and counts what is still to come in the days at risk", async () => {
    scriptLeave(true);
    // Four postings less one day taken: 24 hours, and 8 more on the 31st.
    expect(await read()).toMatchObject({ remainingHours: 24, nextCapCheck: { atRiskHours: 24, comingHours: 8 } });
  });

  it.each(["time_off", "leave_adjustments", "holidays"])("raises when the %s read fails", async (table) => {
    scriptLeave(true, { [table]: down });
    await expect(read()).rejects.toThrow("timeout");
  });
});

describe("getMemberLeave where nothing changed", () => {
  it.each([
    ["a policy a person decides", false, undefined],
    ["the client portal, for a policy that approves itself", true, { clientView: true }],
  ])("%s keeps its figure and its forgiving reads", async (_who, auto, opts) => {
    scriptLeave(auto);
    expect((await read(opts))?.nextCapCheck).toEqual({ date: "2027-01-01", atRiskHours: 16 });
    resetFake();
    scriptLeave(auto, { time_off: down });
    expect((await read(opts))?.remainingHours).toBe(32);
  });
});
