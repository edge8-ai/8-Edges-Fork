import { businessDate } from "@/kernel/config/dates";
import { firstStage, stageLabel, stageOf, type KindKey, type SalesProfile, type StageKey } from "../profile";
import { dueBy } from "./due";
import { workdayOnOrAfter } from "./next-follow-up";
import type { NextStep } from "./next-step";
import { nurtureCadence, type NurtureFacts } from "./nurture-cadence";

// An opportunity's one next step. Today, the board's cards, a list and the
// opportunity's own page all ask this, so they never show two steps or two
// dates for one opportunity. The caller reads the facts, and passes today and
// the public holidays.

/** What the step is worked out from. */
export type StepFacts = {
  kind: KindKey;
  stage: StageKey;
  /** When it reached its stage (an ISO timestamp). */
  stageEnteredAt: string;
  /** The next step saved on it, in someone's words or the profile's. */
  nextStep: string | null;
  nextFollowUpOn: string | null;
  /** The first of the month the customer chose. */
  timingMonth: string | null;
  /** The day of the last call, email, text or note. */
  lastActivityOn: string | null;
  fields: Readonly<Record<string, string | number | boolean | null>>;
  lostReason: string | null;
  /** How a lost one is being kept in touch with; read only when it is lost. */
  nurture: Pick<NurtureFacts, "step" | "lastReplyOn" | "marketingConsent" | "stoppedAt" | "stopReason">;
};

function lostStep(f: StepFacts, profile: SalesProfile, today: string, holidays: ReadonlySet<string>): NextStep {
  if (!profile.cadence) return { text: stageLabel(profile, f.stage, f.kind), due: null };
  const next = nurtureCadence(
    profile.cadence,
    // A follow-up date on a lost one is its next contact, moved there by hand.
    { ...f.nurture, leftOn: businessDate(f.stageEnteredAt), lastContactOn: f.lastActivityOn, reason: f.lostReason, movedTo: f.nextFollowUpOn },
    today,
    holidays,
  );
  return next.stopped ? { text: `Contact stopped: ${next.why}`, due: null } : { text: `${next.how}: ${next.say}`, due: next.dueOn, how: next.how };
}

/** The one next step, today. */
export function nextStepOf(f: StepFacts, profile: SalesProfile, today: string, holidays: ReadonlySet<string>): NextStep {
  const stage = stageOf(profile, f.stage);
  if (stage.outcome === "lost") return lostStep(f, profile, today, holidays);

  const profileStep = profile.nextSteps.reaching[f.stage] ?? stageLabel(profile, f.stage, f.kind);
  const date = stage.dueField ? f.fields[stage.dueField] : null;
  if (typeof date === "string" && date !== "") return { text: profileStep, due: date, hard: true };
  // A won one takes no follow-ups: with no date to wait on, nothing is asked.
  if (stage.outcome === "won") return { text: profileStep, due: null };

  const due = dueBy(f.nextFollowUpOn, f.timingMonth ? workdayOnOrAfter(f.timingMonth, holidays) : null, f.lastActivityOn);
  if (stage.standsApart && due?.reason === "timing") return { text: "Confirm they are ready", due: due.on, confirm: true };
  const isNew = f.stage === firstStage(profile) && f.lastActivityOn === null;
  const saved = f.nextStep?.trim() || (f.stage === firstStage(profile) ? profile.nextSteps.new : profileStep);
  return { text: saved, due: due?.on ?? null, ...(isNew ? { isNew: true } : {}) };
}

/** Late: its step was due before today. A lost one's next contact never is; it is only the next one. */
export function isLate(row: { stage: StageKey; step: NextStep }, profile: SalesProfile, today: string): boolean {
  return row.step.due !== null && row.step.due < today && stageOf(profile, row.stage).outcome !== "lost";
}
