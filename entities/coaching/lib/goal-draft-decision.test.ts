import { describe, expect, it } from "vitest";
import { fieldsOfDraft, newGoalFromDraft, updatedGoalFromDraft, type GoalBeingUpdated } from "./goal-draft-decision";
import { QUARTER_PATTERN } from "./quarter-review";
import type { StoredGoalDraft } from "./goal-draft";

// What the coach's decision on a drafted FAST goal writes to goals (T2.134).
// The two promises the module's header makes are pinned here: a new goal goes
// on the ladder the coach picked, and an update never resets the goal's
// progress, status or ladder.

const draft = (over: Partial<StoredGoalDraft> = {}): StoredGoalDraft => ({
  kind: "new",
  goal_id: null,
  title: "Cut the weekly report turnaround from 3 days to 1",
  description_markdown: "Draft it on Friday and send it after one review.",
  metric_unit: "days to send",
  start_value: 3,
  target_value: 1,
  due_date: "2027-01-31",
  evidence: [{ source: "minutes", quote: "I'd like to own the client report." }],
  ...over,
});

const live = (over: Partial<GoalBeingUpdated> = {}): GoalBeingUpdated => ({
  descriptionMarkdown: "The old description.",
  metricUnit: "days",
  startValue: 4,
  targetValue: 2,
  status: "active",
  quarterLabel: "2026-Q4",
  dueDate: "2026-12-31",
  currentValue: 3,
  stretchMarkdown: "Same day",
  ladder: { kind: "key_result", id: "kr-1" },
  ...over,
});

describe("newGoalFromDraft", () => {
  it("writes an active goal on the coach's ladder, starting where its measure starts", () => {
    const g = newGoalFromDraft(fieldsOfDraft(draft()), { kind: "key_result", id: "kr-9" });
    expect(g).toEqual({
      title: "Cut the weekly report turnaround from 3 days to 1",
      ladder: { kind: "key_result", id: "kr-9" },
      descriptionMarkdown: "Draft it on Friday and send it after one review.",
      status: "active",
      quarterLabel: "2027-Q1",
      metricUnit: "days to send",
      startValue: 3,
      targetValue: 1,
      currentValue: 3,
      dueDate: "2027-01-31",
      stretchMarkdown: null,
    });
  });

  it("files a goal with no due date under the current quarter", () => {
    const g = newGoalFromDraft(fieldsOfDraft(draft({ due_date: null })), { kind: "key_result", id: "kr-9" });
    expect(g.quarterLabel).toMatch(QUARTER_PATTERN);
    expect(g.dueDate).toBeNull();
  });
});

describe("updatedGoalFromDraft", () => {
  it("changes what the draft is about and keeps the goal's ladder, status, progress and stretch", () => {
    const g = updatedGoalFromDraft(fieldsOfDraft(draft({ kind: "update", goal_id: "g-1" })), live());
    expect(g.ladder).toEqual({ kind: "key_result", id: "kr-1" });
    expect(g.status).toBe("active");
    expect(g.currentValue).toBe(3);
    expect(g.stretchMarkdown).toBe("Same day");
    expect(g.targetValue).toBe(1);
    expect(g.title).toBe("Cut the weekly report turnaround from 3 days to 1");
  });

  it("keeps the goal's own value wherever the draft is empty", () => {
    const g = updatedGoalFromDraft(
      fieldsOfDraft(draft({ description_markdown: null, metric_unit: null, start_value: null, due_date: null })),
      live(),
    );
    expect(g.descriptionMarkdown).toBe("The old description.");
    expect(g.metricUnit).toBe("days");
    expect(g.startValue).toBe(4);
    expect(g.dueDate).toBe("2026-12-31");
  });

  it("moves the quarter only when the draft moves the due date", () => {
    expect(updatedGoalFromDraft(fieldsOfDraft(draft({ due_date: "2026-12-31" })), live()).quarterLabel).toBe("2026-Q4");
    expect(updatedGoalFromDraft(fieldsOfDraft(draft({ due_date: null })), live({ quarterLabel: "2026-Q3" })).quarterLabel).toBe("2026-Q3");
    expect(updatedGoalFromDraft(fieldsOfDraft(draft({ due_date: "2027-02-15" })), live()).quarterLabel).toBe("2027-Q1");
  });
});
