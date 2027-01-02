import { beforeEach, describe, expect, it, vi } from "vitest";
import { builderFor, calls, resetFake, script } from "@/kernel/data/testing/fake-company-os";

vi.mock("@/kernel/data/supabase", () => ({ companyOs: { from: (table: string) => builderFor(table) } }));

import { ownLeaveTypes } from "./own-leave-types";

beforeEach(() => resetFake());

describe("ownLeaveTypes", () => {
  it("reads the member's own policy", async () => {
    script("team_members", { data: [{ id: "tm-1", leave_policy_id: "lp-1" }] });
    script("leave_policies", { data: [{ id: "lp-1", leave_types: [{ type: "wedding", label: "Wedding leave", note: "3 paid days", days: 3 }] }] });
    await expect(ownLeaveTypes("tm-1")).resolves.toEqual([{ type: "wedding", label: "Wedding leave", note: "3 paid days", days: 3 }]);
    expect(calls[0].filters).toEqual([["in", "id", ["tm-1"]]]);
    expect(calls[1].filters).toEqual([["in", "id", ["lp-1"]]]);
  });

  it("is empty for a member with no policy", async () => {
    script("team_members", { data: [{ id: "tm-1", leave_policy_id: null }] });
    await expect(ownLeaveTypes("tm-1")).resolves.toEqual([]);
  });

  it("is null when the read fails, so the caller can refuse instead of guessing", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    script("team_members", { data: null, error: { message: "timeout" } }, { data: [{ id: "tm-1", leave_policy_id: "lp-1" }] });
    script("leave_policies", { data: null, error: { message: "timeout" } });
    await expect(ownLeaveTypes("tm-1")).resolves.toBeNull();
    await expect(ownLeaveTypes("tm-1")).resolves.toBeNull();
  });
});
