"use server";

// The coach's decision on the FAST goal drafted from a 1-1 (T2.134): accept it
// as drafted, add it with edits, dismiss it, or undo a dismissal. Coach only:
// the draft quotes the client's status reports, so the gate is the same one the
// private summary's actions use (the profile's coach), not the wider goal gate.
import { requirePermission } from "@/kernel/identity/access-request";
import { requireTeamMember } from "@/kernel/identity/team-auth";
import type { Result } from "@/kernel/data/result";
import { z } from "zod";
// Concrete data files, never the entity index (the same rule as ./goal-actions.ts).
import { assertCoachOwnsMeeting } from "./data/one-on-ones";
import { coachAddGoal, coachUpdateGoal } from "./data/coach-edits";
import { claimGoalDraft, goalForDraftUpdate, reopenGoalDraft } from "./data/goal-draft-decisions";
import { ladderLabelFor, validateGoal, type MyGoalInput } from "./data/my-goals";
import { fieldsOfDraft, newGoalFromDraft, updatedGoalFromDraft, type GoalDraftFields } from "./goal-draft-decision";
import { goalNoticeTarget, goalOwnerContact, notifyGoalChange, summarize } from "./goal-notify";
import { parseLadder } from "./ladder";
import { parseInput, zDay, zId, zLooseText, zMarkdown, zText } from "./schemas";
import { refreshCoachAndDirectory } from "./revalidate";

const zFields = z.object({
  title: zText(200, "Write the goal first."),
  descriptionMarkdown: zMarkdown.nullable(),
  metricUnit: zLooseText(100).nullable(),
  startValue: z.number().finite("Give a real number.").nullable(),
  targetValue: z.number().finite("Give a real number.").nullable(),
  dueDate: zDay.nullable(),
});

const S = {
  decide: z.discriminatedUnion("decision", [
    z.object({ meetingId: zId, decision: z.literal("accept"), ladder: z.string().max(100) }),
    z.object({ meetingId: zId, decision: z.literal("edit"), ladder: z.string().max(100), fields: zFields }),
    z.object({ meetingId: zId, decision: z.literal("dismiss") }),
    z.object({ meetingId: zId, decision: z.literal("undo") }),
  ]),
};

type GoalDraftDecision = z.input<typeof S.decide>;

export async function decideGoalDraft(raw: GoalDraftDecision): Promise<Result> {
  await requirePermission("surface.team");
  const actor = await requireTeamMember();
  const p = parseInput(S.decide, raw);
  if (!p.ok) return p;
  const owned = await assertCoachOwnsMeeting(actor, p.data.meetingId);
  if (!owned) return { ok: false, error: "Not found." };
  const { meeting, profileId } = owned;
  const draft = meeting.goalDraft;
  if (!draft) return { ok: false, error: "There is no drafted goal on this 1-1." };

  if (p.data.decision === "dismiss" || p.data.decision === "undo") {
    const res =
      p.data.decision === "dismiss"
        ? await claimGoalDraft(meeting.id, "dismissed", actor.teamMemberId)
        : await reopenGoalDraft(meeting.id, "dismissed");
    if (res.ok) refreshCoachAndDirectory(profileId);
    return res;
  }

  const fields: GoalDraftFields = p.data.decision === "edit" ? p.data.fields : fieldsOfDraft(draft);
  const decided = p.data.decision === "edit" ? "edited" : "accepted";

  // Build and check the goal before claiming the decision, so a refusal (no
  // ladder picked, the goal to update is gone) leaves the draft proposed.
  let input: MyGoalInput;
  let goalId: string | null = null;
  if (draft.kind === "update" && draft.goal_id) {
    const live = await goalForDraftUpdate(draft.goal_id, profileId);
    if (!live.ok) return live;
    if (!live.goal) return { ok: false, error: "The goal this draft updates is gone. Dismiss the draft and add the goal by hand." };
    input = updatedGoalFromDraft(fields, live.goal);
    goalId = draft.goal_id;
  } else {
    input = newGoalFromDraft(fields, parseLadder(p.data.ladder));
  }
  const invalid = validateGoal(input);
  if (invalid) return { ok: false, error: invalid };

  const claimed = await claimGoalDraft(meeting.id, decided, actor.teamMemberId);
  if (!claimed.ok) return claimed;

  const recipient = goalId ? (await goalNoticeTarget(goalId)).recipient : await goalOwnerContact(profileId);
  const written = goalId ? await coachUpdateGoal(actor, goalId, input) : await coachAddGoal(actor, profileId, input);
  if (!written.ok) {
    const reopened = await reopenGoalDraft(meeting.id, decided);
    if (!reopened.ok) console.error("[coaching/goal-draft] the goal write failed and the draft stayed decided", meeting.id);
    return written;
  }
  notifyGoalChange(actor, goalId ? "updated" : "added", summarize(input, await ladderLabelFor(input.ladder)), recipient);
  refreshCoachAndDirectory(profileId);
  return { ok: true };
}
