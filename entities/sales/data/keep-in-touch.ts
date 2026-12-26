import { shortDay } from "@/kernel/config/dates";
import { firstStage, lostReasonsFor, stageLabel, stageOf, type SalesProfile } from "../lib/profile";
import { monthName } from "../lib/rules/follow-up-choices";
import { cadenceContactLine, cadenceOverview, cadenceStepOf } from "../lib/rules/nurture-cadence";
import { lostMonths, lostSteps, nurtureList, nurtureReasons, nurtureStepPlan, type NurtureChoice, type NurtureColumns } from "../lib/rules/nurture-list";
import { stepSetLine } from "../lib/rules/set-by-hand";
import { logActivity } from "./activity";
import { mustWrite, salesDb } from "./db";
import { consentOn, OPPORTUNITY_NOT_FOUND, readOpportunity, type Opportunity, type OpportunityRow } from "./opportunities";
import { makeMove, whyNotMoved, type After, type Mover } from "./stage-moves";
import { contactsOf } from "./subjects";
import { beforeNurture, undoFollowUp, type FollowUpBefore, type FollowUpUndo, type StageBefore } from "./undo";

// The steps a person takes on a lost opportunity being kept in touch with, and
// the page that lists them. The rule says what a step does (nurture-list.ts);
// here it is logged, written and, when they are interested again, moved.

export type KeepInTouch = { dealId: string; choice: NurtureChoice; body: string };
export type KeepInTouchResult = { ok: true; message: string; reminders: string[]; undo: FollowUpUndo } | { ok: false; error: string };

const columnsOf = (n: NurtureColumns): After => ({ nurture_step: n.step, nurture_stopped_at: n.stoppedAt, nurture_stop_reason: n.stopReason });

/** What the history says of a step, the person's own words after it. */
function lineWords(choice: NurtureChoice, profile: SalesProfile, position: number, body: string): string {
  const said = (() => {
    const cadence = profile.cadence!;
    switch (choice.kind) {
      case "contacted":
        return cadenceContactLine(cadence, position, choice.how, choice.reached);
      case "stopped":
        return `Contact stopped: ${choice.reason.trim()}.`;
      case "again":
        return "Interested again.";
      case "moved":
        return `Next contact moved to ${monthName(choice.month)}.`;
      case "step":
        return stepSetLine(cadence, choice.number);
    }
  })();
  const notes = body.trim();
  return notes ? `${said} ${notes}` : said;
}

/** What the person is told once it is done. */
function doneWords(choice: NurtureChoice, opportunity: Opportunity, followUpOn: string | null): string {
  const { profile } = opportunity.pipeline;
  switch (choice.kind) {
    case "contacted":
      return choice.reached || choice.how === "email" ? "Contact logged." : "No answer logged.";
    case "stopped":
      return `Contact stopped: ${choice.reason.trim()}.`;
    case "again":
      return `Back at ${stageLabel(profile, firstStage(profile), opportunity.kind)}${followUpOn ? `, the follow-up due ${shortDay(followUpOn)}` : ""}.`;
    case "moved":
      return `Next contact moved to ${followUpOn ? shortDay(followUpOn) : monthName(choice.month)}.`;
    case "step":
      return stepSetLine(profile.cadence!, choice.number);
  }
}

/** They are interested again: back to the first stage, a follow-up today, and the cadence starting over should it be lost once more. */
async function backToTheStart(opportunity: Opportunity, columns: NurtureColumns, mover: Mover, today: string): Promise<{ ok: true; reminders: string[]; stage: StageBefore } | { ok: false; error: string }> {
  const { profile } = opportunity.pipeline;
  const { details: d, stage } = opportunity;
  const to = firstStage(profile);
  const after: After = { next_follow_up_on: today, next_step: profile.nextSteps.new, ...columnsOf(columns) };
  const moved = await makeMove({ opportunity, to, mover, note: "Interested again", after });
  if (moved.kind !== "moved") return { ok: false, error: whyNotMoved(moved, opportunity, to) };
  return { ok: true, reminders: moved.reminders, stage: { from: stage.key, to, entered_at: d.stage_entered_at, lost_reason: d.lost_reason } };
}

export async function keepInTouch(input: KeepInTouch, mover: Mover, today: string, holidays: ReadonlySet<string>): Promise<KeepInTouchResult> {
  const opportunity = await readOpportunity(input.dealId);
  if (!opportunity) return { ok: false, error: OPPORTUNITY_NOT_FOUND };
  const { dealId, details: d, pipeline, subjectId } = opportunity;
  const { choice } = input;
  // Consent is read only for the step that needs it: an email.
  const consent = choice.kind === "contacted" && choice.how === "email" ? await consentOn((await contactsOf([subjectId])).get(subjectId) ?? []) : null;
  const state = { stage: opportunity.stage.key, kind: opportunity.kind, step: d.nurture_step, stoppedAt: d.nurture_stopped_at, consent };
  const plan = nurtureStepPlan(state, choice, pipeline.profile, today, new Date().toISOString());
  if ("refused" in plan) return { ok: false, error: plan.refused };

  let before: FollowUpBefore = beforeNurture(opportunity);
  let reminders: string[] = [];
  if (plan.again && plan.nurture) {
    const back = await backToTheStart(opportunity, plan.nurture, mover, today);
    if (!back.ok) return back;
    before = { ...before, stage: back.stage };
    reminders = back.reminders;
  }
  const moves = choice.kind === "moved";
  const logged = await logActivity(
    { dealId, ...plan.line, body: lineWords(choice, pipeline.profile, d.nurture_step, input.body), nextStep: "", timing: null, when: plan.when, before, nextContact: moves },
    mover,
    today,
    holidays,
  );
  if (!logged.ok) return plan.again ? { ok: false, error: `It is back at the start, but the line was not logged: ${logged.error}` } : logged;

  // A contact made or stopped uses up a month it was moved to; a step set by hand leaves the next contact where it is.
  const clears = choice.kind === "contacted" || choice.kind === "stopped";
  if (!plan.again && plan.nurture) {
    const columns = { ...columnsOf(plan.nurture), ...(clears ? { next_follow_up_on: null } : {}) };
    mustWrite(await salesDb.from("sales_opportunities").update(columns).eq("deal_id", dealId), "keeping in touch");
  }
  const followUpOn = logged.followUpOn ?? (clears ? null : d.next_follow_up_on);
  return { ok: true, message: doneWords(choice, opportunity, logged.followUpOn), reminders, undo: { dealId, followUpOn } };
}

/** Undo for any step just taken; one that brought it back from lost is moved back first. */
export async function undoStep(undo: FollowUpUndo, mover: Mover): Promise<{ ok: true } | { ok: false; error: string }> {
  return undoFollowUp(undo, mover, async (stage) => {
    const opportunity = await readOpportunity(undo.dealId);
    const known = opportunity?.pipeline.stages.some((s) => s.key === stage.from);
    if (!opportunity || !known || opportunity.stage.key !== stage.to) return "It has moved since, so it was not undone. Open the opportunity to put it right.";
    const moved = await makeMove({ opportunity, to: stage.from, mover, lostReason: stage.lost_reason, note: "Undone" });
    return moved.kind === "moved" || moved.kind === "already_there" ? null : whyNotMoved(moved, opportunity, stage.from);
  });
}

/** A lost one as the page shows it: `at` is the cadence's step its next contact is, or null once contact has stopped. */
export type LostRow = OpportunityRow & { at: number | null; atName: string | null };
export type KeepInTouchPage = {
  /** Null shows every reason; one that nobody was lost for is not kept. */
  reason: string | null;
  reasons: string[];
  active: LostRow[];
  stopped: LostRow[];
  byMonth: { month: string; rows: LostRow[] }[];
  byStep: { number: number; name: string; rows: LostRow[] }[];
};

/** The page: `rows` are the opportunities the viewer has chosen to see, of any stage. Null where the company keeps no cadence. */
export function keepInTouchPage(rows: readonly OpportunityRow[], profile: SalesProfile, reason: string | null, today: string): KeepInTouchPage | null {
  const { cadence } = profile;
  if (!cadence) return null;
  const lost = rows
    .filter((r) => stageOf(profile, r.stage).outcome === "lost")
    .map((r): LostRow => {
      const at = r.step.how ? cadenceStepOf(cadence, r.nurtureStep) : null;
      return { ...r, at: at?.number ?? null, atName: at?.name ?? null };
    });
  const reasons = nurtureReasons([...new Set(profile.kinds.flatMap((k) => lostReasonsFor(profile, k.key)))], lost);
  const chosen = reason !== null && reasons.includes(reason) ? reason : null;
  const { active, stopped } = nurtureList(lost, chosen);
  const names = cadenceOverview(cadence);
  return {
    reason: chosen,
    reasons,
    active,
    stopped,
    byMonth: lostMonths(active, today),
    byStep: lostSteps(cadence, active).map((s) => ({ ...s, name: names[s.number - 1].name })),
  };
}
