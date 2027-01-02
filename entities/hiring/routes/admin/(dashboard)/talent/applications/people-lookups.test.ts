import { beforeEach, describe, expect, it, vi } from "vitest";
import { answerOnlySelectedColumns, builderFor, calls, resetFake, script } from "@/kernel/data/testing/fake-company-os";

// What the application pages do when a person cannot be read (I2.335.2). A
// panel seat is not taken away on a guess about whose it is, the panel picker
// says it failed, and a note just typed is saved without its author's name.
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@vercel/functions", () => ({ waitUntil: vi.fn() }));
vi.mock("@/kernel/data/supabase", () => ({ companyOs: { from: (table: string) => builderFor(table) }, supabase: {} }));
vi.mock("@/kernel/identity/access-request", () => ({ requirePermission: async () => ({ user: { email: "admin@example.test" } }) }));
vi.mock("@/kernel/audit/audit", () => ({ recordAudit: vi.fn(async () => {}) }));
vi.mock("@/kernel/identity/writes", () => ({ insertDocuments: vi.fn(), deleteDocuments: vi.fn(), updatePeople: vi.fn() }));
vi.mock("@/kernel/messaging/writes", () => ({ insertInteractions: (row: unknown) => builderFor("interactions").insert(row) }));
vi.mock("@/entities/hiring/lib/interview-panelist", () => ({ ensureAiPanelist: vi.fn(), scoreInterview: vi.fn() }));
vi.mock("@/entities/hiring/lib/ats/scorecard", () => ({ writeScorecard: vi.fn() }));
vi.mock("@/entities/hiring/lib/candidate-sensitive", () => ({ upsertCandidateSalary: vi.fn() }));
vi.mock("@/entities/hiring/lib/chain/close", () => ({ closeChainForArchived: vi.fn() }));

const { addApplicationNote } = await import("./actions");
const { listTeamMembers, removePanelist } = await import("./interview-actions");

const down = { error: { message: "db down" } };
const deleted = () => calls.filter((c) => c.ops[0] === "delete").map((c) => c.table);

beforeEach(() => {
  resetFake();
  answerOnlySelectedColumns();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("taking a seat off a panel", () => {
  it("is refused for the AI panelist, known by its address or its metadata", async () => {
    const refused = { ok: false, error: "The AI panelist always holds a seat." };
    script("people", { data: [{ id: "ai", email: "ai-panelist@edge8.local" }] }, { data: [{ id: "ai", metadata: {} }] });
    expect(await removePanelist("round", "ai")).toEqual(refused);
    script("people", { data: [{ id: "ai", email: "other@example.test" }] }, { data: [{ id: "ai", metadata: { is_ai: true } }] });
    expect(await removePanelist("round", "ai")).toEqual(refused);
    expect(deleted()).toEqual([]);
  });

  it("does not happen when either half of who they are cannot be read", async () => {
    script("people", { data: [{ id: "p1", email: "ana@example.test" }] }, down);
    expect(await removePanelist("round", "p1")).toEqual({ ok: false, error: "db down" });
    expect(deleted()).toEqual([]);
  });

  it("goes ahead for a person with no scorecard yet", async () => {
    script("people", { data: [{ id: "p1", email: "ana@example.test" }] }, { data: [{ id: "p1", metadata: {} }] });
    script("interview_scorecards", { data: null });
    script("interview_interviewers", { data: null });
    expect(await removePanelist("round", "p1")).toEqual({ ok: true });
    expect(deleted()).toEqual(["interview_interviewers"]);
  });
});

describe("the people a panel can be picked from", () => {
  it("are named by first name, and their addresses stay on the server", async () => {
    script("people", {
      data: [
        { id: "p1", display_name: "Zoe Tran", preferred_name: null, full_name: null, email: "zoe@example.test" },
        { id: "p2", display_name: "An Le", preferred_name: null, full_name: null, email: "an@example.test" },
      ],
    });
    expect(await listTeamMembers()).toEqual({ ok: true, members: [{ id: "p2", name: "An Le" }, { id: "p1", name: "Zoe Tran" }] });
    expect(calls[0].filters).toEqual([["eq", "is_team_member", true]]);
  });

  it("cannot be read, and the picker is told so", async () => {
    script("people", down);
    expect(await listTeamMembers()).toEqual({ ok: false, error: "db down" });
  });
});

describe("a note on an application", () => {
  const saved = { id: "n1", kind: "note", body: "Strong round.", occurred_at: "2026-12-31T00:00:00Z" };
  const written = () => calls.find((c) => c.table === "interactions")?.payloads[0];

  it("is signed with the writer's name", async () => {
    script("applications", { data: { person_id: "p1" } });
    script("people", { data: [{ id: "admin" }] }, { data: [{ id: "admin", display_name: "Ana Le", preferred_name: null, full_name: null, email: "admin@example.test" }] });
    script("interactions", { data: saved });
    expect(await addApplicationNote("app", "Strong round.")).toMatchObject({ ok: true, item: { author: "Ana Le" } });
    expect(written()).toMatchObject({ metadata: { author_email: "admin@example.test", author_name: "Ana Le" } });
  });

  it.each([
    ["the writer cannot be looked up", [down]],
    ["their name cannot be read", [{ data: [{ id: "admin" }] }, down]],
    ["they have no people row", [{ data: [] }]],
  ])("is saved under their address when %s", async (_why, answers) => {
    script("applications", { data: { person_id: "p1" } });
    script("people", ...answers);
    script("interactions", { data: saved });
    expect(await addApplicationNote("app", "Strong round.")).toMatchObject({ ok: true, item: { author: "admin@example.test" } });
    expect(written()).toMatchObject({ metadata: { author_email: "admin@example.test", author_name: null } });
  });
});
