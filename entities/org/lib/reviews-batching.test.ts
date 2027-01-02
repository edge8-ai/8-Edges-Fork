import { beforeEach, describe, expect, it, vi } from "vitest";
import { builderFor, calls, resetFake, script } from "@/kernel/data/testing/fake-company-os";

// Both review paths used to ask the database once per row: openReviewCycle
// checked for an existing row per rater kind, and the scheduler's dry run
// checked for an existing cycle per member per moment. These tests pin the
// batched shape — one read for the whole set — and that the insert-or-skip
// decision that comes out of it is unchanged.

vi.mock("@/kernel/data/supabase", () => ({
  companyOs: { from: (table: string) => builderFor(table) },
}));
// reviews.ts reaches identity guards wrapped in React's `cache`, which the
// React resolved in the vitest environment does not provide.
vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
  cache: <T,>(fn: T) => fn,
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), unstable_cache: <T,>(fn: T) => fn }));
vi.mock("@/kernel/messaging/email", () => ({ sendTransactionalEmail: vi.fn(async () => ({ ok: true })) }));
// TH.13: telling the Inbox has its own tests (reviews/ask-raters.test.ts); here
// it is a spy, so these pin which parts each path hands it.
const askRaters = vi.hoisted(() => vi.fn(async (ids: readonly string[]) => ids.length));
vi.mock("./reviews/ask-raters", () => ({ askRaters }));
vi.mock("@/entities/org/lib/reviews/ask-raters", () => ({ askRaters }));
vi.mock("@/kernel/config/site-origin", () => ({ getSiteOrigin: async () => "https://edge8.example" }));
// The two nudges, the client review opening (CR.3.5) and the survey round
// reminder (T1.104.5), run last in the scheduler and have their own tests.
const nudges = vi.hoisted(() => ({
  client: vi.fn(async (_today: string, _opts?: unknown) => 0),
  survey: vi.fn(async (_today: string, _opts?: unknown) => 0),
}));
vi.mock("./client-reviews/opening-nudge", () => ({ nudgeClientReviewOpenings: nudges.client }));
vi.mock("./survey-round-nudge", () => ({ nudgeSurveyRounds: nudges.survey }));

// Imported at the top rather than inside the tests. The graph behind these two
// reaches the coaching and org barrels, and a dynamic import inside an `it`
// charges that transform to the test's own clock: it measured 3180ms of the
// 5000ms budget on a loaded machine, and on 2026-09-22 both tests timed out
// together at 5004ms — the second only because the first never got far enough to
// leave the modules cached for it. At the top the graph is paid once during file
// collection, which no test timeout governs, and both assertions measure 1ms.
// vitest hoists `vi.mock` above every import, so the mocks above still apply.
import { openReviewCycle } from "./reviews";
import { runReviewScheduler } from "./review-scheduler";
import { addReviewer } from "./reviews/requests";

const countFor = (table: string) => calls.filter((c) => c.table === table).length;

beforeEach(() => {
  resetFake();
  askRaters.mockClear();
  nudges.client.mockClear();
  nudges.survey.mockClear();
});

/** The members' names, their managers and their two dates, each its own read, then the managers' addresses. */
function scriptMembers(members: { id: string }[]) {
  script("team_members", { data: members }, { data: members }, { data: members }, { data: members }, { data: [] });
}

describe("openReviewCycle", () => {
  it("reads both rater kinds in one query and inserts only the missing side", async () => {
    script(
      "performance_reviews",
      { data: [{ id: "self-1", rater_kind: "self" }] }, // the batched existence read
      { data: { id: "mgr-1" } }, // the manager insert
    );

    const result = await openReviewCycle({
      teamMemberId: "tm1",
      managerId: "tm9",
      reviewType: "midyear",
      cycleLabel: "2026-midyear",
    });

    // One read plus one insert — the read is no longer per rater kind.
    expect(countFor("performance_reviews")).toBe(2);
    expect(result).toEqual({ created: 1, selfId: "self-1", managerId: "mgr-1" });
    // Both parts are handed to the Inbox; the one that already existed is a no-op there.
    expect(askRaters).toHaveBeenCalledWith(["self-1", "mgr-1"]);
  });

  it("tells nobody when the cycle already existed (TH.13)", async () => {
    script("performance_reviews", { data: [{ id: "self-1", rater_kind: "self" }, { id: "mgr-1", rater_kind: "manager" }] });
    await openReviewCycle({ teamMemberId: "tm1", managerId: "tm9", reviewType: "midyear", cycleLabel: "2026-midyear" });
    expect(askRaters).not.toHaveBeenCalled();
  });
});

describe("runReviewScheduler (dry run)", () => {
  it("reads existing cycles once for every member", async () => {
    const members = Array.from({ length: 4 }, (_, i) => ({
      id: `tm${i}`,
      manager_id: "mgr",
      start_date: "2026-08-01",
      contract_start_date: null,
      people: { full_name: `Member ${i}`, first_name: null, preferred_name: null, email: `m${i}@example.com` },
    }));
    scriptMembers(members);
    script("review_cycles", { data: [] }); // no client review cycle in the last year (CR.1.4)
    script(
      "performance_reviews",
      { data: [] }, // the probation-history read
      { data: [] }, // the batched dry-run cycle read
      { data: [] }, // the pending-reminders read
    );

    const result = await runReviewScheduler("2026-09-12", { dryRun: true });

    // Four members, each with a probation moment in window: three reads total,
    // none of them per member.
    expect(countFor("performance_reviews")).toBe(3);
    expect(result.opened).toHaveLength(4);
    // The employee cycle is for employees: the members read leaves contractors out.
    expect(calls.find((c) => c.table === "team_members")!.filters).toContainEqual(["neq", "employment_type", "contract"]);
  });
});

describe("runReviewScheduler (TH.13)", () => {
  it("tells the Inbox about every part still waiting, not only those due a reminder", async () => {
    script("team_members", { data: [] }); // no member has a moment today
    script("review_cycles", { data: [] }); // no client review cycle in the last year (CR.1.4)
    script(
      "performance_reviews",
      { data: [] }, // the probation-history read
      {
        data: [
          // Opened 2026-08-24: 56 days old, past the reminder ceiling, so no email goes.
          { id: "old-mgr", team_member_id: "sam", reviewer_id: "lee", review_type: "probation", rater_kind: "manager", created_at: "2026-08-24T02:00:00Z", reviewer_email: null, access_token: null },
          // Opened 4 days ago: not a reminder day either.
          { id: "new-self", team_member_id: "an", reviewer_id: "an", review_type: "midyear", rater_kind: "self", created_at: "2026-10-15T02:00:00Z", reviewer_email: null, access_token: null },
        ],
      },
    );

    const result = await runReviewScheduler("2026-10-19");

    expect(askRaters).toHaveBeenCalledWith(["old-mgr", "new-self"]);
    expect(result.toldInInbox).toBe(2);
    expect(result.remindersSent).toBe(0);
  });
});

// The survey round reminder (T1.104.5) runs after the client review nudge, so
// a failure in it can never stop a client review's reminder; the run still
// fails, where it is seen.
describe("runReviewScheduler (T1.104.5)", () => {
  it("has sent the client review nudge before the survey round reminder fails", async () => {
    script("team_members", { data: [] });
    script("review_cycles", { data: [] });
    script("performance_reviews", { data: [] }, { data: [] });
    nudges.survey.mockRejectedValueOnce(new Error("survey read failed"));

    await expect(runReviewScheduler("2026-10-19")).rejects.toThrow(/survey read failed/);
    expect(nudges.client).toHaveBeenCalledWith("2026-10-19", { dryRun: false });
    expect(nudges.client.mock.invocationCallOrder[0]).toBeLessThan(nudges.survey.mock.invocationCallOrder[0]!);
    expect(nudges.survey).toHaveBeenCalledTimes(1);
  });
});

describe("addReviewer (TH.13)", () => {
  const row = (over: Record<string, unknown>) => ({
    id: "rev-1", team_member_id: "sam", reviewer_id: "ana", cycle_label: "probation-2026", review_type: "probation", rater_kind: "reviewer",
    status: "open", submitted_at: null, ratings: null, achievements: null, improvements: null, comments: null, decision: null, keeper: null,
    metadata: null, reviewer_email: null, reviewer_name: null, access_token: null, link_sent_at: null, ...over,
  });

  it("tells a new team reviewer's Inbox", async () => {
    script("performance_reviews", { data: null }, { data: row({}) }); // no existing row, then the insert
    script("team_members", { data: [{ id: "ana", people: { full_name: "Ana Silva", first_name: null, preferred_name: null, email: null } }] });
    const r = await addReviewer({ teamMemberId: "sam", cycleLabel: "probation-2026", reviewType: "probation", reviewer: { kind: "team", teamMemberId: "ana" } });
    expect(r.ok).toBe(true);
    expect(askRaters).toHaveBeenCalledWith(["rev-1"]);
  });

  it("tells nobody about an external reviewer, who has no Inbox", async () => {
    script("performance_reviews", { data: null }, { data: row({ id: "ext-1", rater_kind: "external", reviewer_id: null, reviewer_email: "c@client.example", access_token: "t" }) });
    const r = await addReviewer({ teamMemberId: "sam", cycleLabel: "probation-2026", reviewType: "probation", reviewer: { kind: "external", email: "c@client.example", name: "Client" } });
    expect(r.ok).toBe(true);
    expect(askRaters).not.toHaveBeenCalled();
  });
});

// CR.1.4: the scheduler and client reviews. A member placed at a client with a
// recent client review cycle gets none of the company's own reviews (probation,
// mid-year or renewal, since 2026-11-21); a client manager is
// never mailed. Since CR.5.5 the daily scheduler reminds no client part at
// all: a member's reminder goes before the cycle's due date, from the client
// review emails routine (client-reviews/member-email-scheduler).
describe("runReviewScheduler (CR.1.4, CR.5.5)", () => {
  it("skips the mid-year review of a member a client reviews, reminds no client part, and mails no client contact", async () => {
    const { sendTransactionalEmail } = await import("@/kernel/messaging/email");
    vi.mocked(sendTransactionalEmail).mockClear();
    // A contract that began on 12 June puts the mid-year review on 12 November.
    const ana = {
      id: "ana",
      manager_id: "mgr",
      start_date: "2026-06-12",
      contract_start_date: "2026-06-12",
      people: { full_name: "Ana Silva", first_name: null, preferred_name: null, email: "ana@example.com" },
    };
    scriptMembers([ana]);
    script("review_cycles", { data: [{ company_id: "client-1" }] });
    script("staff_assignments", { data: [{ team_member_id: "ana", company_id: "client-1" }] });
    script(
      "performance_reviews",
      { data: [] }, // the probation-history read
      {
        data: [
          // A client manager's part, opened a week ago, with an address on it.
          { id: "cm", team_member_id: "ana", reviewer_id: null, review_type: "client", rater_kind: "client_manager", created_at: "2026-11-05T02:00:00Z", reviewer_email: "manager@client.example", access_token: "t" },
          // Ana's own client part, opened three days ago: the old day-three reminder's day.
          { id: "self", team_member_id: "ana", reviewer_id: "ana", review_type: "client", rater_kind: "self", created_at: "2026-11-09T02:00:00Z", reviewer_email: null, access_token: null },
        ],
      },
    );

    const result = await runReviewScheduler("2026-11-12");

    expect(result.opened).toEqual([]);
    expect(calls.some((c) => c.table === "performance_reviews" && c.ops.includes("insert"))).toBe(false);
    expect(sendTransactionalEmail).not.toHaveBeenCalled();
    expect(result.remindersSent).toBe(0);
  });

  it("opens no probation or renewal review for a member a client reviews either", async () => {
    const { sendTransactionalEmail } = await import("@/kernel/messaging/email");
    vi.mocked(sendTransactionalEmail).mockClear();
    const person = (name: string) => ({ full_name: name, first_name: null, preferred_name: null, email: `${name.toLowerCase()}@example.com` });
    // A contract that began on 12 December 2025 puts the renewal on 12 November 2026.
    const bao = { id: "bao", manager_id: "lead", start_date: "2025-12-12", contract_start_date: "2025-12-12", people: person("Bao") };
    // A start on 1 October 2026 puts probation six weeks later, on 12 November.
    const chi = { id: "chi", manager_id: "lead", start_date: "2026-10-01", contract_start_date: null, people: person("Chi") };
    scriptMembers([bao, chi]);
    script("review_cycles", { data: [{ company_id: "client-1" }] });
    script("staff_assignments", {
      data: [
        { team_member_id: "bao", company_id: "client-1" },
        { team_member_id: "chi", company_id: "client-1" },
      ],
    });
    script("performance_reviews", { data: [] }, { data: [] }); // probation history, then pending reminders

    const result = await runReviewScheduler("2026-11-12");

    expect(result.opened).toEqual([]);
    expect(calls.some((c) => c.table === "performance_reviews" && c.ops.includes("insert"))).toBe(false);
    expect(sendTransactionalEmail).not.toHaveBeenCalled();
  });
});
