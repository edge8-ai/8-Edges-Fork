import { beforeEach, describe, expect, it, vi } from "vitest";
import { builderFor, calls, resetFake, script } from "@/kernel/data/testing/fake-company-os";

// What onboarding does when it cannot read the team: it opens no journey and
// records nothing, so the next pass finds the work still to do.
vi.mock("@/kernel/data/supabase", () => ({ companyOs: { from: (table: string) => builderFor(table) }, supabase: {} }));
vi.mock("@/kernel/messaging/email", () => ({ sendTransactionalEmail: vi.fn() }));
vi.mock("@/kernel/audit/audit", () => ({ recordAudit: vi.fn() }));
vi.mock("@/kernel/config/site-origin", () => ({ getSiteOrigin: () => "https://edge8.test" }));
vi.mock("@/kernel/identity/may-open", () => ({ emailsWhoMayOpen: vi.fn(async (emails: string[]) => emails) }));
vi.mock("@/kernel/identity/writes", () => ({ updateTeamMembers: (patch: unknown) => builderFor("team_members").update(patch) }));
vi.mock("@/entities/hiring", () => ({ latestApplicationOf: vi.fn(), requisitionRecruiter: vi.fn() }));

const { backfillJourneys, ensureJourney, recordDay8Response } = await import("./cycle");
const { applyProbationDecision } = await import("./probation-decision");

const down = { error: { message: "db down" } };
const inserts = (table: string) => calls.filter((c) => c.table === table && c.ops[0] === "insert");

beforeEach(resetFake);

describe("ensureJourney", () => {
  it("opens the journey and gives the Day 1 tasks the start date as their due date", async () => {
    script("onboarding_plans", { data: null }, { data: null }, { data: [] });
    script("team_members", { data: [{ id: "m1", start_date: "2026-08-03" }] });
    script("onboarding_tasks", { data: [] }, { data: null });
    await ensureJourney("m1");
    expect(inserts("onboarding_plans")).toHaveLength(1);
    const tasks = inserts("onboarding_tasks")[0].payloads[0] as { due_date: string | null }[];
    expect(new Set(tasks.map((t) => t.due_date))).toEqual(new Set(["2026-08-03"]));
  });

  it("writes nothing when the start date cannot be read, so a later pass can still do it all", async () => {
    script("onboarding_plans", { data: null });
    script("team_members", down);
    await expect(ensureJourney("m1")).rejects.toThrow("db down");
    expect(calls.filter((c) => c.ops[0] === "insert")).toEqual([]);
  });
});

it("backfillJourneys looks at employees now or starting, never contractors, and raises on a failed read", async () => {
  script("team_members", { data: [] }, down);
  expect(await backfillJourneys()).toBe(0);
  expect(calls[0].filters).toContainEqual(["neq", "employment_type", "contract"]);
  expect(calls[0].filters).toContainEqual(["in", "status", ["active", "on_leave", "notice", "pre_start"]]);
  await expect(backfillJourneys()).rejects.toThrow("db down");
});

describe("recordDay8Response", () => {
  it("links the response to the journey of the person who answered", async () => {
    script("team_members", { data: [{ id: "m1", person_id: "p1" }] });
    script("onboarding_plans", { data: { id: "j1", day8_response_id: null } }, { data: null });
    expect(await recordDay8Response("p1", "r1")).toEqual({ ok: true });
    expect(calls.find((c) => c.ops[0] === "update")?.payloads[0]).toMatchObject({ day8_response_id: "r1" });
  });

  it("does nothing for somebody not on the team, and says so when that cannot be read", async () => {
    script("team_members", { data: [] }, down);
    expect(await recordDay8Response("p1", "r1")).toEqual({ ok: true });
    expect(await recordDay8Response("p1", "r1")).toEqual({ ok: false, error: "team_members: db down" });
    expect(calls.some((c) => c.table === "onboarding_plans")).toBe(false);
  });
});

it("applyProbationDecision records nothing for somebody it cannot read, cannot find, or who is past probation", async () => {
  const input = { subjectTeamMemberId: "m1", decision: "terminate" as const, decidedByTmId: null, actorEmail: "manager@example.test" };
  script("team_members", down, { data: [] }, { data: [{ id: "m1", employment_stage: "full_time", people: { full_name: "Ana" } }] });
  expect(await applyProbationDecision(input)).toEqual({ ok: false, error: "db down" });
  expect(await applyProbationDecision(input)).toEqual({ ok: false, error: "Team member not found." });
  expect(await applyProbationDecision(input)).toMatchObject({ ok: false, error: expect.stringMatching(/not on probation/) });
  expect(calls.some((c) => c.table === "onboarding_plans")).toBe(false);
});

it("applyProbationDecision answers an error, and records nothing, when the journey cannot be read", async () => {
  script("team_members", { data: [{ id: "m1", employment_stage: "probation", people: { full_name: "Ana" } }] });
  script("onboarding_plans", down);
  const input = { subjectTeamMemberId: "m1", decision: "terminate" as const, decidedByTmId: null, actorEmail: "manager@example.test" };
  expect(await applyProbationDecision(input)).toEqual({ ok: false, error: "db down" });
  expect(calls.some((c) => c.ops[0] === "insert" || c.ops[0] === "update")).toBe(false);
});
