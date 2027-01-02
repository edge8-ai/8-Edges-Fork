import { beforeEach, describe, expect, it, vi } from "vitest";
import { builderFor, calls, fakeSupabase, resetFake, script } from "@/kernel/data/testing/fake-company-os";

// Finishing the welcome tour writes the person's whole metadata back. A read
// that failed used to count as an empty record, so the save wiped their
// certifications, personal address and everything else kept there.

vi.mock("@/kernel/data/supabase", () => fakeSupabase());
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/kernel/identity/access-request", () => ({ requirePermission: vi.fn() }));
vi.mock("@/kernel/identity/team-auth", () => ({ requireTeamMember: async () => ({ personId: "p-1", teamMemberId: "tm-1" }) }));
vi.mock("@/kernel/identity/writes", () => ({ updatePeople: (row: unknown) => builderFor("people").update(row) }));
vi.mock("@/entities/onboarding", () => ({ tickOwnOnboardingTask: vi.fn() }));

const { setOnboardingDone } = await import("./actions");

const writes = () => calls.filter((c) => c.ops.includes("update"));

beforeEach(() => {
  resetFake();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("setOnboardingDone", () => {
  it("writes nothing and says so when the current record cannot be read", async () => {
    // The second answer is for the write that must not happen.
    script("people", { error: { message: "connection reset" } }, { error: null });
    expect(await setOnboardingDone(true)).toEqual({ ok: false, error: expect.any(String) });
    expect(writes()).toHaveLength(0);
  });

  it("keeps everything else in the record, on the person's own row", async () => {
    script("people", { data: [{ id: "p-1", metadata: { personal_email: "me@example.test", certifications: { a: 1 } } }] }, { error: null });
    expect(await setOnboardingDone(true)).toEqual({ ok: true });
    expect(writes()[0].payloads[0]).toMatchObject({ metadata: { personal_email: "me@example.test", certifications: { a: 1 }, onboarding_completed_at: expect.any(String) } });
    expect(writes()[0].filters).toEqual([["eq", "id", "p-1"]]);
  });

  it("says so when the save fails", async () => {
    script("people", { data: [{ id: "p-1", metadata: null }] }, { error: { message: "down" } });
    expect((await setOnboardingDone(false)).ok).toBe(false);
  });
});
