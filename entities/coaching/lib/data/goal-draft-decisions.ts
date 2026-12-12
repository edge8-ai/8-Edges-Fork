// The database half of the coach's decision on a drafted FAST goal (T2.134).
//
// A decision is claimed before the goal is written: the state moves off
// "proposed" only where it is still "proposed", so two clicks (or two tabs)
// write one goal, not two. If the goal write then fails, the claim is released
// and the draft is back where the coach left it.
import { companyOs } from "@/kernel/data/supabase";
import type { Result } from "@/kernel/data/result";
import type { GoalBeingUpdated } from "../goal-draft-decision";
import { UNDECIDED_GOAL_DRAFT, goalDraftPatch, shapeGoalDraft, type CurrentGoal, type GoalDraftOutput } from "../goal-draft";
import type { GoalStatus, LadderInput } from "../types";

type Decided = "accepted" | "edited" | "dismissed";

/** Move a proposed draft to the coach's decision. Not ok when it was not proposed. */
export async function claimGoalDraft(meetingId: string, to: Decided, decidedBy: string): Promise<Result> {
  const { data, error } = await companyOs
    .from("coaching_one_on_ones")
    .update({ goal_draft_state: to, goal_draft_decided_at: new Date().toISOString(), goal_draft_decided_by: decidedBy })
    .eq("id", meetingId)
    .eq("goal_draft_state", "proposed")
    .select("id");
  if (error) {
    console.error("[coaching/goal-draft] claim", error);
    return { ok: false, error: "Could not save your decision." };
  }
  return (data ?? []).length === 1 ? { ok: true } : { ok: false, error: "This draft was already decided. Reload the page." };
}

/**
 * Put a decided draft back to proposed: after a goal write that failed, or when
 * the coach undoes a dismissal. `from` names the state it is leaving, so an
 * undo can never reopen a draft that was accepted into a goal.
 */
export async function reopenGoalDraft(meetingId: string, from: Decided): Promise<Result> {
  const { data, error } = await companyOs
    .from("coaching_one_on_ones")
    .update({ goal_draft_state: "proposed", goal_draft_decided_at: null, goal_draft_decided_by: null })
    .eq("id", meetingId)
    .eq("goal_draft_state", from)
    .select("id");
  if (error) {
    console.error("[coaching/goal-draft] reopen", error);
    return { ok: false, error: "Could not save your decision." };
  }
  return (data ?? []).length === 1 ? { ok: true } : { ok: false, error: "Nothing to undo. Reload the page." };
}

/**
 * The live goal an update draft changes, only when it is the same person's
 * goal: a goal_id that points elsewhere is treated as no goal at all.
 */
export async function goalForDraftUpdate(
  goalId: string,
  profileId: string,
): Promise<{ ok: true; goal: GoalBeingUpdated | null } | { ok: false; error: string }> {
  const { data, error } = await companyOs
    .from("goals")
    .select(
      "coaching_profile_id, description_markdown, metric_unit, start_value, target_value, status, quarter_label, due_date, current_value, stretch_markdown, objective_id, key_result_id",
    )
    .eq("id", goalId)
    .maybeSingle();
  if (error) {
    console.error("[coaching/goal-draft] goals", error);
    return { ok: false, error: "Could not read the goal this draft updates." };
  }
  if (!data || data.coaching_profile_id !== profileId) return { ok: true, goal: null };
  const ladder: LadderInput = data.key_result_id
    ? { kind: "key_result", id: data.key_result_id }
    : data.objective_id
      ? { kind: "objective", id: data.objective_id }
      : { kind: "none" };
  return {
    ok: true,
    goal: {
      descriptionMarkdown: data.description_markdown,
      metricUnit: data.metric_unit,
      startValue: data.start_value,
      targetValue: data.target_value,
      status: data.status as GoalStatus,
      quarterLabel: data.quarter_label,
      dueDate: data.due_date,
      currentValue: data.current_value,
      stretchMarkdown: data.stretch_markdown,
      ladder,
    },
  };
}

// The drafted FAST goal (T2.134), coach-tier only. Written only while the
// coach has not decided on the last one, so a re-summarised transcript never
// undoes an accept, an edit or a dismissal. The caller skips it when the
// person's goals could not be read, since an update could not be matched. A
// failed write leaves the recap saved and is logged: the draft is a suggestion.
export async function saveGoalDraft(meetingId: string, rawDraft: GoalDraftOutput, currentGoals: readonly CurrentGoal[]): Promise<void> {
  const draft = shapeGoalDraft(rawDraft, currentGoals);
  const { error } = await companyOs
    .from("coaching_one_on_ones")
    .update(goalDraftPatch(draft))
    .eq("id", meetingId)
    .or(UNDECIDED_GOAL_DRAFT);
  if (error) console.error("[coaching-ai] goal draft write failed:", error.message);
}
