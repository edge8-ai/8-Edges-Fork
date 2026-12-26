// What the coach's decision on a drafted FAST goal (T2.134) writes to goals.
// Pure, so the mapping is tested without a database: the action reads the
// stored draft and, for an update, the live goal, and hands both here.
//
// A new goal is written as an active goal on the ladder the coach picked on the
// draft card: every FAST goal ladders to a company goal, and the model is not
// asked to choose one. An update changes only what the draft is about (title,
// description, measure, due date) and keeps the goal's ladder, status, current
// value and stretch, so accepting a drafted target never resets progress. A
// field the draft leaves empty keeps the goal's own value rather than blanking it.
import { currentQuarterLabel, quarterLabelFor } from "./fast-checks";
import type { MyGoalInput } from "./data/my-goals";
import type { StoredGoalDraft } from "./goal-draft";
import type { GoalStatus, LadderInput } from "./types";

/** The fields the coach can change on the draft card before adding it. */
export type GoalDraftFields = {
  title: string;
  descriptionMarkdown: string | null;
  metricUnit: string | null;
  startValue: number | null;
  targetValue: number | null;
  dueDate: string | null;
};

/** The live goal an update draft changes, as the action reads it. */
export type GoalBeingUpdated = {
  descriptionMarkdown: string | null;
  metricUnit: string | null;
  startValue: number | null;
  targetValue: number | null;
  status: GoalStatus;
  quarterLabel: string | null;
  dueDate: string | null;
  currentValue: number | null;
  stretchMarkdown: string | null;
  ladder: LadderInput;
};

export function fieldsOfDraft(draft: StoredGoalDraft): GoalDraftFields {
  return {
    title: draft.title,
    descriptionMarkdown: draft.description_markdown,
    metricUnit: draft.metric_unit,
    startValue: draft.start_value,
    targetValue: draft.target_value,
    dueDate: draft.due_date,
  };
}

/** A new goal from the draft, on the ladder the coach picked. */
export function newGoalFromDraft(fields: GoalDraftFields, ladder: LadderInput): MyGoalInput {
  return {
    title: fields.title,
    ladder,
    descriptionMarkdown: fields.descriptionMarkdown,
    status: "active",
    quarterLabel: fields.dueDate ? quarterLabelFor(fields.dueDate) : currentQuarterLabel(),
    metricUnit: fields.metricUnit,
    startValue: fields.startValue,
    targetValue: fields.targetValue,
    // A goal starts where its measure starts; the member moves it from there.
    currentValue: fields.startValue,
    dueDate: fields.dueDate,
    stretchMarkdown: null,
  };
}

/** The live goal with the draft's changes over it. */
export function updatedGoalFromDraft(fields: GoalDraftFields, goal: GoalBeingUpdated): MyGoalInput {
  // The quarter follows the due date only when the draft moved it; a goal
  // whose date stayed keeps the quarter it was filed under.
  const dueDate = fields.dueDate ?? goal.dueDate;
  const quarterLabel = dueDate && dueDate !== goal.dueDate ? quarterLabelFor(dueDate) : goal.quarterLabel;
  return {
    title: fields.title,
    ladder: goal.ladder,
    descriptionMarkdown: fields.descriptionMarkdown ?? goal.descriptionMarkdown,
    status: goal.status,
    quarterLabel,
    metricUnit: fields.metricUnit ?? goal.metricUnit,
    startValue: fields.startValue ?? goal.startValue,
    targetValue: fields.targetValue ?? goal.targetValue,
    currentValue: goal.currentValue,
    dueDate,
    stretchMarkdown: goal.stretchMarkdown,
  };
}
