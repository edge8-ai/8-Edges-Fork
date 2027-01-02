import { describe, expect, it } from "vitest";
import {
  MAX_GOAL_EVIDENCE,
  UNDECIDED_GOAL_DRAFT,
  goalDraftOutput,
  goalDraftPatch,
  readGoalDraft,
  shapeGoalDraft,
  storedGoalDraft,
  type GoalDraftOutput,
} from "./goal-draft";
import { coachingSummaryOutput } from "./prompts";

const GOAL = { id: "11111111-1111-4111-8111-111111111111", title: "Ship the release notes" };

const NO_GOAL: GoalDraftOutput = {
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

const NEW_GOAL: GoalDraftOutput = {
  outcome: "draft",
  kind: "new",
  update_of: null,
  title: "  Cut the client's release cycle   to one week ",
  description_markdown: "The client said releases feel slow.",
  metric_unit: "days",
  start_value: 14,
  target_value: 7,
  due_date: "2027-03-31",
  evidence: [
    { source: "status_report", quote: "Client: releases take two weeks." },
    { source: "minutes", quote: "I want to own the release." },
  ],
};

describe("shapeGoalDraft: ambiguity means no draft", () => {
  it("stores nothing when the model finds no clear goal", () => {
    expect(shapeGoalDraft(NO_GOAL, [GOAL])).toBeNull();
  });

  it("stores nothing for a draft without a title", () => {
    expect(shapeGoalDraft({ ...NEW_GOAL, title: "  " }, [GOAL])).toBeNull();
  });

  it("stores nothing for a draft without evidence", () => {
    expect(shapeGoalDraft({ ...NEW_GOAL, evidence: [{ source: "minutes", quote: " " }] }, [GOAL])).toBeNull();
  });

  it("stores nothing for an update of a goal the person does not have", () => {
    expect(shapeGoalDraft({ ...NEW_GOAL, kind: "update", update_of: "Some other goal" }, [GOAL])).toBeNull();
  });

  it("stores nothing for an update that could mean two goals", () => {
    const twins = [GOAL, { id: "22222222-2222-4222-8222-222222222222", title: "ship the  release notes" }];
    expect(shapeGoalDraft({ ...NEW_GOAL, kind: "update", update_of: "Ship the release notes" }, twins)).toBeNull();
  });
});

describe("shapeGoalDraft: a clear draft", () => {
  it("keeps a new goal, tidied, with its evidence", () => {
    const draft = shapeGoalDraft(NEW_GOAL, [GOAL]);
    expect(draft).toEqual({
      kind: "new",
      goal_id: null,
      title: "Cut the client's release cycle to one week",
      description_markdown: "The client said releases feel slow.",
      metric_unit: "days",
      start_value: 14,
      target_value: 7,
      due_date: "2027-03-31",
      evidence: NEW_GOAL.evidence,
    });
    expect(storedGoalDraft.safeParse(draft).success).toBe(true);
  });

  it("names the goal an update changes, matched by its title whatever the spacing or case", () => {
    const draft = shapeGoalDraft({ ...NEW_GOAL, kind: "update", update_of: " ship the release NOTES " }, [GOAL]);
    expect(draft?.kind).toBe("update");
    expect(draft?.goal_id).toBe(GOAL.id);
  });

  it("drops a date that is not a real day and a number that is not finite", () => {
    const draft = shapeGoalDraft({ ...NEW_GOAL, due_date: "2027-02-30", target_value: Number.NaN }, [GOAL]);
    expect(draft?.due_date).toBeNull();
    expect(draft?.target_value).toBeNull();
  });

  it("keeps at most MAX_GOAL_EVIDENCE quotes, without repeats", () => {
    const quotes = Array.from({ length: MAX_GOAL_EVIDENCE + 2 }, (_, i) => ({ source: "minutes" as const, quote: `Quote ${i}.` }));
    const draft = shapeGoalDraft({ ...NEW_GOAL, evidence: [quotes[0], quotes[0], ...quotes] }, [GOAL]);
    expect(draft?.evidence).toHaveLength(MAX_GOAL_EVIDENCE);
    expect(new Set(draft?.evidence.map((e) => e.quote)).size).toBe(MAX_GOAL_EVIDENCE);
  });
});

describe("the goal draft pair", () => {
  it("is proposed with a draft and empty without one, never a placeholder", () => {
    const draft = shapeGoalDraft(NEW_GOAL, [GOAL]);
    expect(goalDraftPatch(draft)).toEqual({ goal_draft: draft, goal_draft_state: "proposed" });
    expect(goalDraftPatch(null)).toEqual({ goal_draft: null, goal_draft_state: null });
  });

  it("replaces only a draft the coach has not decided on", () => {
    expect(UNDECIDED_GOAL_DRAFT).toBe("goal_draft_state.is.null,goal_draft_state.eq.proposed");
  });
});

describe("the model's goal draft output", () => {
  it("has an explicit no-draft outcome the schema accepts with every field empty", () => {
    expect(goalDraftOutput.parse(NO_GOAL).outcome).toBe("no_clear_goal");
  });

  it("refuses an outcome outside draft and no_clear_goal", () => {
    expect(goalDraftOutput.safeParse({ ...NO_GOAL, outcome: "maybe" }).success).toBe(false);
  });

  it("is required on the summary, so a reply that skipped it fails rather than saving silently", () => {
    const reply = {
      summary_markdown: "Private.",
      shared_summary_markdown: "Shared.",
      mode_split_estimate: { coach: 80, mentor: 15, direct: 5 },
      commitments: [],
      shared_language: "en",
      learning: { member_learned: [], coach_learned: [], learn_together: "", try_before_next: "" },
      goal_draft: NO_GOAL,
    };
    expect(coachingSummaryOutput.safeParse(reply).success).toBe(true);
    expect(coachingSummaryOutput.safeParse({ ...reply, goal_draft: undefined }).success).toBe(false);
  });
});

describe("readGoalDraft", () => {
  const stored = {
    kind: "new",
    goal_id: null,
    title: "Cut the weekly report turnaround from 3 days to 1",
    description_markdown: null,
    metric_unit: null,
    start_value: null,
    target_value: null,
    due_date: null,
    evidence: [{ source: "minutes", quote: "I'd like to own the client report." }],
  };

  it("reads a stored draft with its state", () => {
    expect(readGoalDraft(stored, "dismissed")).toEqual({ draft: stored, state: "dismissed" });
  });

  it("shows a draft that no longer parses as no draft, state and all", () => {
    expect(readGoalDraft({ ...stored, evidence: [] }, "proposed")).toEqual({ draft: null, state: null });
    expect(readGoalDraft(stored, "maybe")).toEqual({ draft: null, state: null });
    expect(readGoalDraft(null, null)).toEqual({ draft: null, state: null });
  });
});
