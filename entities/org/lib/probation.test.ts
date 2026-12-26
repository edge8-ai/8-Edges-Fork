import { beforeEach, describe, expect, it, vi } from "vitest";
import { calls, fakeSupabase, resetFake, script } from "@/kernel/data/testing/fake-company-os";

// The probation list feeds the Onboarding page's "Probation decisions", the
// admin home and the assistant's talent and manager tools. A contractor has no
// probation to decide, so the read leaves them out (18 Dec 2026).
vi.mock("@/kernel/data/supabase", () => fakeSupabase());

const { getProbationRows } = await import("./probation");

beforeEach(() => resetFake());

describe("getProbationRows", () => {
  it("reads employees on probation, never contractors", async () => {
    script("team_members", { data: [] });
    await getProbationRows("2026-12-18");
    const read = calls.find((c) => c.table === "team_members")!;
    expect(read.filters).toContainEqual(["eq", "employment_stage", "probation"]);
    expect(read.filters).toContainEqual(["neq", "employment_type", "contract"]);
  });
});
