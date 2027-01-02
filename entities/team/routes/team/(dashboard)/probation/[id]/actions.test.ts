import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeSupabase, resetFake, script } from "@/kernel/data/testing/fake-company-os";

// Who decided a probation is recorded by their address, so a decision whose
// decider cannot be read is not made.

vi.mock("@/kernel/data/supabase", () => fakeSupabase());
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/kernel/identity/access-request", () => ({ requirePermission: vi.fn() }));
const actor = { personId: "p-1", teamMemberId: "tm-1", isAdmin: false };
vi.mock("@/kernel/identity/team-auth", () => ({ requireTeamMember: async () => actor }));
const applyProbationDecision = vi.hoisted(() => vi.fn(async (_input: unknown) => ({ ok: true })));
vi.mock("@/entities/onboarding", () => ({ applyProbationDecision, DECISION_BY_CHOICE: { extend: "extend_probation_30" }, TALENT_DIRECTOR_EMAIL: "talent@example.test" }));

const { canDecideProbation, recordProbationDecisionAction } = await import("./actions");

beforeEach(() => {
  resetFake();
  applyProbationDecision.mockClear();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("recordProbationDecisionAction", () => {
  const subject = { data: [{ id: "tm-2", manager_id: "tm-1" }] };

  it("records who decided", async () => {
    script("team_members", subject);
    script("people", { data: [{ id: "p-1", email: "manager@example.test" }] });
    expect((await recordProbationDecisionAction("tm-2", "extend")).ok).toBe(true);
    expect(applyProbationDecision).toHaveBeenCalledWith(expect.objectContaining({ actorEmail: "manager@example.test", decidedByTmId: "tm-1" }));
  });

  it.each([
    ["is not on file", { data: [] }, "Team member not found."],
    ["cannot be read", { error: { message: "down" } }, "Could not record the decision. Try again."],
  ])("decides nothing when the member %s", async (_what, answer, error) => {
    script("team_members", answer);
    expect(await recordProbationDecisionAction("tm-2", "extend")).toEqual({ ok: false, error });
    expect(applyProbationDecision).not.toHaveBeenCalled();
  });

  it("decides nothing when who is deciding cannot be read", async () => {
    script("team_members", subject);
    script("people", { error: { message: "down" } });
    expect((await recordProbationDecisionAction("tm-2", "extend")).ok).toBe(false);
    expect(applyProbationDecision).not.toHaveBeenCalled();
  });
});

describe("canDecideProbation", () => {
  it("lets the talent director decide, and nobody when the read fails", async () => {
    script("people", { data: [{ id: "p-1", email: "Talent@Example.test" }] }, { error: { message: "down" } });
    expect(await canDecideProbation(actor, "tm-9")).toBe(true);
    expect(await canDecideProbation(actor, "tm-9")).toBe(false);
  });
});
