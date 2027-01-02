import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeSupabase, resetFake, script } from "@/kernel/data/testing/fake-company-os";

vi.mock("@/kernel/data/supabase", () => fakeSupabase());

import { memberCycle } from "./member-cycle";

const probation = { id: "tm-1", employment_stage: "probation", probation_ends_on: "2027-01-31" };
const contract = { id: "tm-1", contract_start_date: "2026-11-30" };

beforeEach(() => resetFake());

describe("memberCycle", () => {
  it("answers the stage and the two dates", async () => {
    script("team_members", { data: [probation] }, { data: [contract] });
    expect(await memberCycle("tm-1")).toMatchObject({ employment_stage: "probation", probation_ends_on: "2027-01-31", contract_start_date: "2026-11-30" });
  });

  it.each([
    ["probation", [{ error: { message: "timeout" } }, { data: [contract] }]],
    ["contract date", [{ data: [probation] }, { error: { message: "timeout" } }]],
  ])("raises when the %s cannot be read, rather than showing it blank", async (_what, answers) => {
    script("team_members", ...answers);
    await expect(memberCycle("tm-1")).rejects.toThrow("timeout");
  });
});
