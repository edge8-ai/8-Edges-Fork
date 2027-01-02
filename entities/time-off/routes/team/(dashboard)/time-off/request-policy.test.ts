import { beforeEach, describe, expect, it, vi } from "vitest";
import { calls, fakeSupabase, resetFake, script } from "@/kernel/data/testing/fake-company-os";

// What a request for leave is told about the member's policy. The approval mode
// and the types on offer come from the same rules, read once, and a failed read
// means something different to each. actions.test.ts stubs both answers; here
// they are the real ones, over the fake tables.
vi.mock("@/kernel/data/supabase", () => fakeSupabase());
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/kernel/identity/access-request", () => ({ requirePermission: vi.fn() }));
vi.mock("@/kernel/identity/team-auth", () => ({ requireTeamMember: async () => ({ teamMemberId: "tm-1", personId: "p-1" }) }));
vi.mock("@/entities/team", () => vi.importActual("@/entities/team/lib/data"));
const requestOwnLeave = vi.hoisted(() => vi.fn(async (_actor: unknown, _input: unknown, _policy: unknown) => ({ ok: true, autoApproved: false, days: 1 })));
vi.mock("@/entities/time-off/lib/own-leave-request", () => ({ requestOwnLeave }));

import { requestOwnTimeOff } from "./actions";

const wedding = { type: "wedding", label: "Wedding leave", note: "3 paid days", days: 3 };
const onPolicy = { data: [{ id: "tm-1", leave_policy_id: "lp-1" }] };
const down = { error: { message: "timeout" } };

async function policyTold() {
  await requestOwnTimeOff({ leaveType: "wedding", startDate: "2027-03-01", endDate: "2027-03-01", isHalfDay: false, reason: "" });
  return requestOwnLeave.mock.calls[0][2];
}

beforeEach(() => {
  resetFake();
  requestOwnLeave.mockClear();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("the policy a request for leave is filed under", () => {
  it("is read once, for the approval mode and the types together", async () => {
    script("team_members", onPolicy);
    script("leave_policies", { data: [{ id: "lp-1", name: "Core", auto_approve: true, leave_types: [wedding] }] });
    expect(await policyTold()).toEqual({ policyName: "Core", autoApprove: true, leaveTypes: [wedding] });
    expect(calls.map((c) => c.table)).toEqual(["team_members", "leave_policies"]);
  });

  // A null list of types is what makes requestOwnLeave refuse the request.
  it.each([
    ["the member", () => script("team_members", down)],
    ["the policy", () => (script("team_members", onPolicy), script("leave_policies", down))],
  ])("approves nothing by itself and offers no types when %s cannot be read", async (_what, fail) => {
    fail();
    expect(await policyTold()).toEqual({ policyName: null, autoApprove: false, leaveTypes: null });
  });
});
