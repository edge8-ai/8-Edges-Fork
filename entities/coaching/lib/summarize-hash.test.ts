import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { builderFor, calls, resetFake, script } from "@/kernel/data/testing/fake-company-os";

// K.12: summarizeMeeting skips the model when the transcript it would send
// hashes to the value stored by the last successful run. Re-running a recap on
// an unchanged transcript used to spend a full `deep` call to reproduce the
// summary already on the row.
//
// The fake Supabase client is the kernel's house fake
// (kernel/data/testing/fake-company-os.ts), which throws on a read nobody
// scripted.

const create = vi.fn(async () => ({}));

vi.mock("@/kernel/data/supabase", () => ({
  companyOs: { from: (table: string) => builderFor(table) },
}));
vi.mock("@/kernel/ai/client", () => ({
  anthropicIfConfigured: () => ({ messages: { create } }),
}));
vi.mock("@/kernel/ai/models", () => ({ modelFor: () => "claude-test-model", siteModelFor: () => "claude-test-model", hostFor: () => null, fallbackFor: () => null }));
// A factory mock replaces the whole module. jsonSchemaFor is here because
// prompts.ts derives the summary schema at module load (ADR 0006).
// The model's reply, one object per test so a case can swap the goal draft.
const GOAL_ID = "11111111-1111-4111-8111-111111111111";
const DRAFTED = {
  outcome: "draft",
  kind: "update",
  update_of: "Ship the release notes",
  title: "Ship the release notes the client reads before each demo",
  description_markdown: "The client said the notes are what they read first.",
  metric_unit: null,
  start_value: null,
  target_value: null,
  due_date: null,
  evidence: [{ source: "status_report", quote: "Client asked for notes before every demo." }],
};
const NO_GOAL = {
  outcome: "no_clear_goal",
  kind: null,
  update_of: null,
  title: null,
  description_markdown: null,
  metric_unit: null,
  start_value: null,
  target_value: null,
  due_date: null,
  evidence: [],
};
const reply = vi.hoisted(() => ({ goalDraft: null as unknown }));
const draftContext = vi.hoisted(() => ({ currentGoals: [] as { id: string; title: string }[] | null }));

// A factory mock replaces the whole module. jsonSchemaFor is here because
// prompts.ts derives the summary schema at module load (ADR 0006).
vi.mock("@/kernel/ai/response", () => ({
  jsonSchemaFor: () => ({}),
  readTextOutput: () => ({ ok: true, text: "text" }),
  readStructuredOutput: () => ({
    ok: true,
    data: {
      summary_markdown: "Private.",
      shared_summary_markdown: "Shared.",
      mode_split_estimate: { coach: 80, mentor: 15, direct: 5 },
      commitments: [],
      // The model reports English; the profile below pins Vietnamese, which wins.
      shared_language: "en",
      learning: {
        member_learned: ["Bạn học được cách đọc release notes của khách hàng."],
        coach_learned: [],
        learn_together: "",
        try_before_next: "Pair với QA lead của khách hàng trong một release.",
      },
      goal_draft: reply.goalDraft,
    },
  }),
}));
// The goal draft's own reads (status reports, current goals) are its module's
// question; here they answer with one current goal, or none readable.
vi.mock("./goal-draft-context", () => ({
  goalDraftContext: async () => ({ statusReports: "(no status reports)", currentGoals: draftContext.currentGoals }),
}));
vi.mock("./data/goals", () => ({
  getEdgesLadderOptions: async () => ({ objectives: [], keyResults: [] }),
}));

import { summarizeMeeting } from "./ai";

const TRANSCRIPT = "Coach: how did the week go? Member: the pricing draft landed.";
const HASH = createHash("sha256").update(TRANSCRIPT).digest("hex");

function meeting(patch: Record<string, unknown>) {
  return {
    id: "meeting-1",
    coaching_profile_id: "profile-1",
    held_on: "2026-09-16",
    transcript_sha256: null,
    summary_markdown: null,
    prep_markdown: null,
    // The transcript only ever comes from the linked meeting now (K.11).
    linked_meeting: { call_transcripts: [{ transcript: TRANSCRIPT }] },
    ...patch,
  };
}

const PROFILE = {
  id: "profile-1",
  coach_id: "coach-1",
  retention_root: null,
  private_profile_markdown: null,
  cadence_days: 14,
  recap_language: "vi",
  team_members: { people: { full_name: "Ada", preferred_name: "Ada" }, positions: { title: "Engineer" } },
};

/**
 * A run that reaches the model, in the order it reads: the meeting, the
 * profile, the recap context (standing documents, commitments, the last held
 * 1-1 and goals, all empty), a second read of the meeting row, the meeting's
 * update, then the commitments check after it.
 */
function scriptSummarize(row: Record<string, unknown>) {
  // The last answer is the goal draft's own update, after the recap's.
  script("coaching_one_on_ones", { data: row }, { data: null }, { data: null }, { error: null }, { error: null });
  script("coaching_profiles", { data: PROFILE });
  script("coaching_commitments", { data: [] }, { data: [] });
  for (const table of ["coaching_context", "goals"]) script(table, { data: [] });
}

beforeEach(() => {
  resetFake();
  create.mockClear();
  reply.goalDraft = DRAFTED;
  draftContext.currentGoals = [{ id: GOAL_ID, title: "Ship the release notes" }];
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "log").mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe("summarizeMeeting transcript hash", () => {
  it("skips the model when the stored hash matches and a summary exists", async () => {
    script("coaching_one_on_ones", { data: meeting({ transcript_sha256: HASH, summary_markdown: "Private." }) });

    const res = await summarizeMeeting("meeting-1");

    expect(res).toEqual({ ok: true });
    expect(create).not.toHaveBeenCalled();
    expect(calls.some((c) => c.ops.includes("update"))).toBe(false);
  });

  it("still calls the model when the hash matches but no summary was written", async () => {
    scriptSummarize(meeting({ transcript_sha256: HASH }));

    const res = await summarizeMeeting("meeting-1");

    expect(res).toEqual({ ok: true });
    expect(create).toHaveBeenCalledTimes(1);
  });

  it("stores the hash of the transcript it summarised", async () => {
    scriptSummarize(meeting({}));

    const res = await summarizeMeeting("meeting-1");

    expect(res).toEqual({ ok: true });
    const update = calls.find((c) => c.table === "coaching_one_on_ones" && c.ops.includes("update"));
    const patch = update?.payloads[0] as Record<string, unknown>;
    expect(patch.transcript_sha256).toBe(HASH);
    expect(patch.summary_markdown).toBe("Private.");
    // T2.134: the learning notes close the shared recap, under the pinned
    // language's headings.
    expect(patch.shared_summary_markdown).toBe(
      "Shared.\n\n## Những điều chúng ta học được\n\n**Bạn học được**\n- Bạn học được cách đọc release notes của khách hàng.\n\n**Một điều thử trước buổi 1-1 tới:** Pair với QA lead của khách hàng trong một release.",
    );
  });

  it("names the member's pinned recap language in the user message", async () => {
    scriptSummarize(meeting({}));

    await summarizeMeeting("meeting-1");

    const body = (create.mock.calls as unknown as [{ messages: { content: string }[] }][])[0][0];
    expect(body.messages[0].content).toContain("# Recap language\nVietnamese");
  });
});

describe("summarizeMeeting goal draft (T2.134)", () => {
  const updates = () => calls.filter((c) => c.table === "coaching_one_on_ones" && c.ops.includes("update"));

  it("stores the draft as proposed, only on a 1-1 whose last draft the coach has not decided", async () => {
    scriptSummarize(meeting({}));

    expect(await summarizeMeeting("meeting-1")).toEqual({ ok: true });

    const [recap, draft] = updates();
    const patch = draft.payloads[0] as { goal_draft: { kind: string; goal_id: string; evidence: unknown[] }; goal_draft_state: string };
    expect(patch.goal_draft_state).toBe("proposed");
    expect(patch.goal_draft.kind).toBe("update");
    expect(patch.goal_draft.goal_id).toBe(GOAL_ID);
    expect(draft.filters).toContainEqual(["eq", "id", "meeting-1"]);
    expect(draft.filters).toContainEqual(["or", "goal_draft_state.is.null,goal_draft_state.eq.proposed"]);
    // Coach-tier only: the status report quote never reaches the shared recap.
    const recapPatch = recap.payloads[0] as Record<string, unknown>;
    expect(String(recapPatch.shared_summary_markdown)).not.toContain("Client asked for notes");
    expect(recapPatch).not.toHaveProperty("goal_draft");
  });

  it("clears an undecided draft when the model finds no clear goal, with no placeholder", async () => {
    reply.goalDraft = NO_GOAL;
    scriptSummarize(meeting({}));

    expect(await summarizeMeeting("meeting-1")).toEqual({ ok: true });

    const draft = updates()[1];
    expect(draft.payloads[0]).toEqual({ goal_draft: null, goal_draft_state: null });
  });

  it("writes no draft at all when the person's goals could not be read", async () => {
    draftContext.currentGoals = null;
    // No draft update follows the recap's, so the meeting table answers four times.
    script("coaching_one_on_ones", { data: meeting({}) }, { data: null }, { data: null }, { error: null });
    script("coaching_profiles", { data: PROFILE });
    script("coaching_commitments", { data: [] }, { data: [] });
    for (const table of ["coaching_context", "goals"]) script(table, { data: [] });

    expect(await summarizeMeeting("meeting-1")).toEqual({ ok: true });

    expect(updates()).toHaveLength(1);
  });
});

