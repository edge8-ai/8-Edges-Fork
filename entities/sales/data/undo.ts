import { z } from "zod";
import { mustRows } from "@/kernel/data/read";
import type { Opportunity } from "./opportunities";
import { mustWrite, salesDb } from "./db";

// Undo for a step just taken. A step keeps the opportunity as it found it on
// the line it logs, and Undo puts back that; the browser hands back only which
// opportunity and which date, so nothing else is taken from it.
//
// Undo runs only while nothing has moved since: the line is still the last on
// the opportunity and the undoer's own, and the follow-up is still the date the
// step set. The put-back comes first, and only then does the line go, so a
// failed put-back never loses the line. A line that moved the stage is moved
// back before either, by the caller's own move, so it is never half undone.

const StageBefore = z.object({ from: z.string(), to: z.string(), entered_at: z.string(), lost_reason: z.string().nullable() });
const NurtureBefore = z.object({ step: z.number().int().min(0), stopped_at: z.string().nullable(), stop_reason: z.string().nullable() });
const Before = z.object({
  next_follow_up_on: z.string().nullable(),
  next_step: z.string().nullable(),
  timing_note: z.string().nullable(),
  timing_month: z.string().nullable(),
  /** A step that moved the stage: from, to, and the clock and lost reason it left. */
  stage: StageBefore.optional(),
  /** A step that keeps in touch with a lost one: the cadence's place. */
  nurture: NurtureBefore.optional(),
});

export type StageBefore = z.infer<typeof StageBefore>;
/** What a step changes, as it found it. */
export type FollowUpBefore = z.infer<typeof Before>;
/** What a step hands back for its Undo: the opportunity, and the date it set (null for a step that set none). */
export type FollowUpUndo = { dealId: string; followUpOn: string | null };

/** The opportunity as it is before a step, for the line the step logs. */
export function beforeStep({ details: d }: Pick<Opportunity, "details">): FollowUpBefore {
  return { next_follow_up_on: d.next_follow_up_on, next_step: d.next_step, timing_note: d.timing_note, timing_month: d.timing_month };
}

/** The same with the cadence's place, for a step that keeps in touch. */
export function beforeNurture(opportunity: Pick<Opportunity, "details">): FollowUpBefore {
  const { details: d } = opportunity;
  return { ...beforeStep(opportunity), nurture: { step: d.nurture_step, stopped_at: d.nurture_stopped_at, stop_reason: d.nurture_stop_reason } };
}

const NOT_UNDONE = "It has changed since, so it was not undone. Open the opportunity to put it right.";
const LINE_STAYED = "The follow-up is back as it was, but the logged line could not be taken away. Open the opportunity to see it.";
const NOTHING_KEPT = "This line has nothing to undo. Open the opportunity to put it right.";

type Line = { id: string; follow_up_on: string | null; logged_by: string | null; occurred_at: string; before: unknown };

/** Puts the opportunity back as its last line kept it, then takes that line away; or refuses, having changed nothing. `moveBack` says why it could not, or null once it has. */
export async function undoFollowUp(
  undo: FollowUpUndo,
  actor: { personId: string | null },
  moveBack?: (stage: StageBefore) => Promise<string | null>,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const [now, lines] = await Promise.all([
    salesDb.from("sales_opportunities").select("next_follow_up_on").eq("deal_id", undo.dealId).limit(1),
    salesDb.from("sales_activity").select("id, follow_up_on, logged_by, occurred_at, before").eq("deal_id", undo.dealId).order("occurred_at", { ascending: false }).limit(2),
  ]);
  const followUp = (mustRows(now, "[sales] the follow-up to undo") as unknown as { next_follow_up_on: string | null }[])[0];
  const [latest, earlier] = mustRows(lines, "[sales] the line to undo") as unknown as Line[];
  if (followUp?.next_follow_up_on !== undo.followUpOn || !latest || !actor.personId || latest.logged_by !== actor.personId) return { ok: false, error: NOT_UNDONE };
  const kept = Before.safeParse(latest.before);
  if (!kept.success) return { ok: false, error: NOTHING_KEPT };
  const { stage, nurture, ...followUpWas } = kept.data;
  if (stage) {
    if (!moveBack) return { ok: false, error: NOT_UNDONE };
    const refused = await moveBack(stage);
    if (refused) return { ok: false, error: refused };
  }

  const update = salesDb
    .from("sales_opportunities")
    .update({
      ...followUpWas,
      // When it was last worked is the newest line left, or none; never the browser's word.
      last_activity_at: earlier?.occurred_at ?? null,
      // The stage's own clock and lost reason, not the move back's.
      ...(stage ? { stage_entered_at: stage.entered_at, lost_reason: stage.lost_reason } : {}),
      ...(nurture ? { nurture_step: nurture.step, nurture_stopped_at: nurture.stopped_at, nurture_stop_reason: nurture.stop_reason } : {}),
    })
    .eq("deal_id", undo.dealId);
  // A move back clears the follow-up, or sets another, so the date is checked only where the stage stayed.
  const guarded = stage ? update : undo.followUpOn === null ? update.is("next_follow_up_on", null) : update.eq("next_follow_up_on", undo.followUpOn);
  const restored = await guarded.select("deal_id");
  mustWrite(restored, "undo: the follow-up");
  if (!restored.data?.length) return { ok: false, error: NOT_UNDONE };

  const removed = await salesDb.from("sales_activity").delete().eq("id", latest.id);
  if (removed.error) {
    console.error("[sales] undo: the follow-up was put back, but the logged line was not taken away", removed.error.message);
    return { ok: false, error: LINE_STAYED };
  }
  return { ok: true };
}
