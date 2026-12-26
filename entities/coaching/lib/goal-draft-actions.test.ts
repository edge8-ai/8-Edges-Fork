import { beforeEach, describe, expect, it, vi } from "vitest";

// The coach's decision on a drafted FAST goal (T2.134), with every writer
// mocked so each test can say what was and was NOT written. The action's
// promises: only the profile's coach decides; a refusal (no ladder, a goal
// that is gone) leaves the draft proposed; a failed goal write reopens it.

const m = vi.hoisted(() => ({
  owned: null as unknown,
  claim: vi.fn(),
  reopen: vi.fn(),
  live: vi.fn(),
  add: vi.fn(),
  update: vi.fn(),
  notify: vi.fn(),
}));

vi.mock("@/kernel/data/supabase", () => ({ companyOs: { from: () => { throw new Error("no database in this suite"); } } }));
vi.mock("@/kernel/identity/access-request", () => ({ requirePermission: vi.fn(async () => {}) }));
vi.mock("@/kernel/identity/team-auth", () => ({ requireTeamMember: vi.fn(async () => ({ teamMemberId: "tm-coach" })) }));
vi.mock("./data/one-on-ones", () => ({ assertCoachOwnsMeeting: vi.fn(async () => m.owned) }));
vi.mock("./data/coach-edits", () => ({ coachAddGoal: m.add, coachUpdateGoal: m.update }));
vi.mock("./data/goal-draft-decisions", () => ({ claimGoalDraft: m.claim, reopenGoalDraft: m.reopen, goalForDraftUpdate: m.live }));
vi.mock("./data/my-goals", async (orig) => ({ ...(await orig<typeof import("./data/my-goals")>()), ladderLabelFor: vi.fn(async () => null) }));
vi.mock("./goal-notify", () => ({
  goalNoticeTarget: vi.fn(async () => ({ recipient: null })),
  goalOwnerContact: vi.fn(async () => null),
  notifyGoalChange: m.notify,
  summarize: vi.fn(() => "summary"),
}));
vi.mock("./revalidate", () => ({ refreshCoachAndDirectory: vi.fn() }));

import { decideGoalDraft } from "./goal-draft-actions";
import type { StoredGoalDraft } from "./goal-draft";

const MEETING = "11111111-1111-4111-8111-111111111111";
const GOAL = "22222222-2222-4222-8222-222222222222";

const draft = (over: Partial<StoredGoalDraft> = {}): StoredGoalDraft => ({
  kind: "new",
  goal_id: null,
  title: "Cut the weekly report turnaround from 3 days to 1",
  description_markdown: null,
  metric_unit: "days to send",
  start_value: 3,
  target_value: 1,
  due_date: "2027-01-31",
  evidence: [{ source: "minutes", quote: "I'd like to own the client report." }],
  ...over,
});

const own = (d: StoredGoalDraft | null) => {
  m.owned = { meeting: { id: MEETING, goalDraft: d, goalDraftState: d ? "proposed" : null }, profileId: "p-1" };
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  own(draft());
  m.claim.mockResolvedValue({ ok: true });
  m.reopen.mockResolvedValue({ ok: true });
  m.add.mockResolvedValue({ ok: true });
  m.update.mockResolvedValue({ ok: true });
});

describe("decideGoalDraft", () => {
  it("answers Not found to anyone but the profile's coach, and writes nothing", async () => {
    m.owned = null;
    expect(await decideGoalDraft({ meetingId: MEETING, decision: "dismiss" })).toEqual({ ok: false, error: "Not found." });
    expect(m.claim).not.toHaveBeenCalled();
  });

  it("refuses a new goal with no ladder before claiming the decision", async () => {
    const res = await decideGoalDraft({ meetingId: MEETING, decision: "accept", ladder: "" });
    expect(res).toEqual({ ok: false, error: "Pick the company goal this ladders up to." });
    expect(m.claim).not.toHaveBeenCalled();
    expect(m.add).not.toHaveBeenCalled();
  });

  it("accepts a new goal onto the picked ladder and tells the member", async () => {
    const res = await decideGoalDraft({ meetingId: MEETING, decision: "accept", ladder: "key_result:kr-9" });
    expect(res).toEqual({ ok: true });
    expect(m.claim).toHaveBeenCalledWith(MEETING, "accepted", "tm-coach");
    expect(m.add).toHaveBeenCalledWith(
      { teamMemberId: "tm-coach" },
      "p-1",
      expect.objectContaining({ status: "active", ladder: { kind: "key_result", id: "kr-9" }, targetValue: 1 }),
    );
    expect(m.notify).toHaveBeenCalledWith(expect.anything(), "added", "summary", null);
  });

  it("writes no goal when the claim is refused", async () => {
    m.claim.mockResolvedValue({ ok: false, error: "This draft was already decided. Reload the page." });
    const res = await decideGoalDraft({ meetingId: MEETING, decision: "accept", ladder: "key_result:kr-9" });
    expect(res.ok).toBe(false);
    expect(m.add).not.toHaveBeenCalled();
  });

  it("reopens the draft when the goal write fails", async () => {
    m.add.mockResolvedValue({ ok: false, error: "Could not add the goal." });
    const res = await decideGoalDraft({ meetingId: MEETING, decision: "accept", ladder: "key_result:kr-9" });
    expect(res).toEqual({ ok: false, error: "Could not add the goal." });
    expect(m.reopen).toHaveBeenCalledWith(MEETING, "accepted");
    expect(m.notify).not.toHaveBeenCalled();
  });

  it("refuses an update whose goal is gone, leaving the draft proposed", async () => {
    own(draft({ kind: "update", goal_id: GOAL }));
    m.live.mockResolvedValue({ ok: true, goal: null });
    const res = await decideGoalDraft({ meetingId: MEETING, decision: "accept", ladder: "" });
    expect(res.ok).toBe(false);
    expect(m.claim).not.toHaveBeenCalled();
  });

  it("writes the coach's edits over the live goal and keeps its ladder", async () => {
    own(draft({ kind: "update", goal_id: GOAL }));
    m.live.mockResolvedValue({
      ok: true,
      goal: {
        descriptionMarkdown: null,
        metricUnit: "days",
        startValue: 4,
        targetValue: 2,
        status: "active",
        quarterLabel: "2026-Q4",
        dueDate: "2026-12-31",
        currentValue: 3,
        stretchMarkdown: null,
        ladder: { kind: "key_result", id: "kr-1" },
      },
    });
    const fields = { title: "Send the report the day the sprint closes", descriptionMarkdown: null, metricUnit: null, startValue: null, targetValue: 0, dueDate: null };
    const res = await decideGoalDraft({ meetingId: MEETING, decision: "edit", ladder: "", fields });
    expect(res).toEqual({ ok: true });
    expect(m.claim).toHaveBeenCalledWith(MEETING, "edited", "tm-coach");
    expect(m.update).toHaveBeenCalledWith(
      { teamMemberId: "tm-coach" },
      GOAL,
      expect.objectContaining({ title: "Send the report the day the sprint closes", targetValue: 0, currentValue: 3, ladder: { kind: "key_result", id: "kr-1" } }),
    );
  });

  it("dismisses and undoes a dismissal without touching goals", async () => {
    expect(await decideGoalDraft({ meetingId: MEETING, decision: "dismiss" })).toEqual({ ok: true });
    expect(m.claim).toHaveBeenCalledWith(MEETING, "dismissed", "tm-coach");
    expect(await decideGoalDraft({ meetingId: MEETING, decision: "undo" })).toEqual({ ok: true });
    expect(m.reopen).toHaveBeenCalledWith(MEETING, "dismissed");
    expect(m.add).not.toHaveBeenCalled();
    expect(m.update).not.toHaveBeenCalled();
  });

  it("refuses a 1-1 with no draft", async () => {
    own(null);
    expect((await decideGoalDraft({ meetingId: MEETING, decision: "dismiss" })).ok).toBe(false);
    expect(m.claim).not.toHaveBeenCalled();
  });
});
