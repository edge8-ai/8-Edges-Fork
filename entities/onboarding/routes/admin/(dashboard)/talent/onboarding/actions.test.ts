import { beforeEach, describe, expect, it, vi } from "vitest";
import { builderFor, calls, resetFake, script } from "@/kernel/data/testing/fake-company-os";

// T1.108. "Who we lost" writes talent's comment on why someone left. The list
// is drawn only for a reader who may see the team's records, so the write asks
// for that too, and it writes only a row that has left.
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/kernel/data/supabase", () => ({ companyOs: { from: (table: string) => builderFor(table) } }));
let held: string[] = [];
vi.mock("@/kernel/identity/access-request", () => ({
  requirePermission: vi.fn(async () => ({ user: { email: "admin@example.test" }, may: (p: string) => held.includes(p) })),
}));
vi.mock("@/kernel/audit/audit", () => ({ recordAudit: vi.fn(async () => {}) }));
vi.mock("@/entities/onboarding", () => ({ savePlanLink: vi.fn(), uploadPlanDocument: vi.fn(), setJourneyStage: vi.fn() }));
vi.mock("@/entities/onboarding/lib/writes", () => ({ updateOnboardingTasks: vi.fn() }));
vi.mock("@/kernel/identity/writes", () => ({
  updateTeamMembers: (row: unknown) => builderFor("team_members").update(row),
}));

import { adminSetTerminationNote } from "./actions";
import { recordAudit } from "@/kernel/audit/audit";

const ID = "3b241101-e2bb-4255-8caf-4136c566a962";

beforeEach(() => {
  resetFake();
  held = ["onboarding.manage", "org.people"];
  vi.mocked(recordAudit).mockClear();
});

describe("adminSetTerminationNote", () => {
  it("refuses a reader who may not see the team's records, and writes nothing", async () => {
    held = ["onboarding.manage"];
    expect(await adminSetTerminationNote(ID, "Moved abroad.")).toEqual({ ok: false, error: "You cannot edit team records." });
    expect(calls).toEqual([]);
  });

  it("writes the trimmed comment to the leaver's row, and only to a row that has left", async () => {
    script("team_members", { data: [{ id: ID }] });
    expect(await adminSetTerminationNote(ID, "  Moved abroad.  ")).toEqual({ ok: true });
    expect(calls).toHaveLength(1);
    expect(calls[0].payloads[0]).toMatchObject({ termination_note: "Moved abroad." });
    expect(calls[0].filters).toContainEqual(["eq", "id", ID]);
    expect(calls[0].filters).toContainEqual(["eq", "status", "alumni"]);
  });

  it("records that the comment changed, never what it says", async () => {
    script("team_members", { data: [{ id: ID }] });
    await adminSetTerminationNote(ID, "Moved abroad.");
    expect(JSON.stringify(vi.mocked(recordAudit).mock.calls)).not.toContain("Moved abroad");
    expect(recordAudit).toHaveBeenCalledWith(expect.objectContaining({ recordId: ID, context: expect.objectContaining({ cleared: false }) }));
  });

  it("clears the comment on empty", async () => {
    script("team_members", { data: [{ id: ID }] });
    expect(await adminSetTerminationNote(ID, "")).toEqual({ ok: true });
    expect(calls[0].payloads[0]).toMatchObject({ termination_note: null });
  });

  it("says so when the person is no longer listed as having left", async () => {
    script("team_members", { data: [] });
    expect(await adminSetTerminationNote(ID, "Moved abroad.")).toEqual({
      ok: false,
      error: "This person is no longer listed as having left.",
    });
  });

  it("refuses a comment past the limit, and an id that is not one, before writing", async () => {
    expect((await adminSetTerminationNote(ID, "x".repeat(2001))).ok).toBe(false);
    expect((await adminSetTerminationNote("tm1", "Moved abroad.")).ok).toBe(false);
    expect(calls).toEqual([]);
  });
});
