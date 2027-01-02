import { beforeEach, describe, expect, it, vi } from "vitest";
import { builderFor, calls, resetFake, script } from "@/kernel/data/testing/fake-company-os";

vi.mock("@/kernel/data/supabase", () => ({ companyOs: { from: (table: string) => builderFor(table) } }));

import { policyApprovesItself } from "./self-approving-policy";

beforeEach(() => resetFake());

describe("policyApprovesItself", () => {
  it("answers from the member's own policy", async () => {
    const member = { data: [{ id: "tm-1", leave_policy_id: "lp-1" }] };
    script("team_members", member, member);
    script("leave_policies", { data: [{ id: "lp-1", auto_approve: true }] }, { data: [{ id: "lp-1", auto_approve: false }] });
    await expect(policyApprovesItself("tm-1")).resolves.toBe(true);
    await expect(policyApprovesItself("tm-1")).resolves.toBe(false);
    expect(calls[0].filters).toEqual([["in", "id", ["tm-1"]]]);
  });

  it("is false for a member with no policy", async () => {
    script("team_members", { data: [{ id: "tm-1", leave_policy_id: null }] });
    await expect(policyApprovesItself("tm-1")).resolves.toBe(false);
  });

  it("is null when the read failed, which is not a no", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    script("team_members", { data: null, error: { message: "timeout" } }, { data: [{ id: "tm-1", leave_policy_id: "lp-1" }] });
    script("leave_policies", { data: null, error: { message: "timeout" } });
    await expect(policyApprovesItself("tm-1")).resolves.toBeNull();
    await expect(policyApprovesItself("tm-1")).resolves.toBeNull();
  });
});
