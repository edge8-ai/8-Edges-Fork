import { beforeEach, expect, it, vi } from "vitest";
import { calls, fakeSupabase, resetFake, script } from "@/kernel/data/testing/fake-company-os";

// The picker offers active team members only, and the action holds that line:
// an issue is never stored against anyone else, nor when that cannot be read.
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/kernel/data/supabase", () => fakeSupabase());
vi.mock("@/kernel/identity/access-request", () => ({ requirePermission: async () => ({ user: { email: "admin@example.test" } }) }));
vi.mock("@/kernel/audit/audit", () => ({ recordAudit: vi.fn() }));
vi.mock("@/entities/org", () => ({ ISSUE_DIAGNOSES: [], ISSUE_STATUSES: [] }));

const { setIssueAssignee } = await import("./actions");
const membership = (id: string) => ({ id, person_id: "p1" });
const stored = () => calls.filter((c) => c.table === "issues").map((c) => c.payloads[0]);

beforeEach(resetFake);

it("stores an active team member", async () => {
  script("team_members", { data: [membership("m1")] });
  script("issues", { data: null });
  expect(await setIssueAssignee("i1", "p1")).toEqual({ ok: true });
  expect(stored()).toEqual([{ assignee_person_id: "p1" }]);
  expect(calls[0].filters).toContainEqual(["in", "status", ["active"]]);
});

it("refuses somebody with no active membership, somebody with two, and a failed read", async () => {
  script("team_members", { data: [] }, { data: [membership("m1"), membership("m2")] }, { error: { message: "db down" } });
  expect(await setIssueAssignee("i1", "p1")).toEqual({ ok: false, error: "That person is not an active team member." });
  expect(await setIssueAssignee("i1", "p1")).toMatchObject({ ok: false, error: expect.stringMatching(/more than one active/) });
  expect(await setIssueAssignee("i1", "p1")).toEqual({ ok: false, error: "db down" });
  expect(stored()).toEqual([]);
});
