import { stageLabel, stageOf, type KindKey, type SalesProfile, type StageKey } from "../profile";
import type { FollowUpWhen } from "./next-follow-up";
import type { NextStep } from "./next-step";
import { addMonths, cadenceStepOf, positionAtStep, type Cadence } from "./nurture-cadence";

// The lost ones being kept in touch with: the list by next contact, the board
// by month or by step, and what each step taken on one logs and writes. A
// contact made counts as the cadence's step. Someone interested again goes back
// to the first stage with a follow-up today and the cadence cleared. The caller
// reads the record, passes today and the instant, and makes the writes.

/** How they were contacted. */
export type Contact = "call" | "text" | "email";

/** One step taken on a lost opportunity. */
export type NurtureChoice =
  | { kind: "contacted"; how: Contact; reached: boolean }
  | { kind: "stopped"; reason: string }
  /** `how` null: they came to us, so it is logged as a note. */
  | { kind: "again"; how: Contact | null }
  /** The next contact moved to another month; `month` is its first day. */
  | { kind: "moved"; month: string }
  /** The cadence's step (1 is the first) set by hand. */
  | { kind: "step"; number: number };

/** What a step reads of the record: its stage, the contacts counted, whether contact stopped, and their consent to marketing email. */
export type NurtureState = { stage: StageKey; kind: KindKey; step: number; stoppedAt: string | null; consent: string | null };

export type NurtureColumns = { step: number; stoppedAt: string | null; stopReason: string | null };

export type NurturePlan = {
  line: { kind: Contact | "note"; outcome: "reached" | "no_answer" | null };
  /** It goes back to the first stage. */
  again: boolean;
  /** The next follow-up it sets, or null for none. */
  when: Extract<FollowUpWhen, { on: string }> | null;
  /** The cadence's place after it; null leaves it as it was. */
  nurture: NurtureColumns | null;
};

const NO_CONSENT = "They have not agreed to marketing email, so this contact is a call or a text.";
const STOPPED = "Contact with them has stopped.";
/** How many months the board shows, this one first. */
const MONTHS_SHOWN = 5;

/** What this step does to an opportunity in this state (`now` is the instant it is taken), or why not. */
export function nurtureStepPlan(state: NurtureState, choice: NurtureChoice, profile: SalesProfile, today: string, now: string): NurturePlan | { refused: string } {
  if (stageOf(profile, state.stage).outcome !== "lost") return { refused: `It is at ${stageLabel(profile, state.stage, state.kind)}, so it is not lost.` };
  const { cadence } = profile;
  if (!cadence) return { refused: "Lost ones are not kept in touch with here." };
  // Interested again is the one step that contact having stopped does not stand in the way of: they came back to us.
  if (choice.kind === "again") {
    const line = choice.how ? ({ kind: choice.how, outcome: choice.how === "email" ? null : "reached" } as const) : ({ kind: "note", outcome: null } as const);
    return { line, again: true, when: { on: today }, nurture: { step: 0, stoppedAt: null, stopReason: null } };
  }
  if (state.stoppedAt !== null) return { refused: STOPPED };
  const note = { line: { kind: "note", outcome: null }, again: false, when: null } as const;
  switch (choice.kind) {
    case "contacted": {
      if (choice.how === "email" && state.consent !== "subscribed") return { refused: NO_CONSENT };
      // Sending an email is not a reply, so it has no outcome.
      const outcome = choice.how === "email" ? null : choice.reached ? "reached" : "no_answer";
      return { line: { kind: choice.how, outcome }, again: false, when: null, nurture: { step: state.step + 1, stoppedAt: null, stopReason: null } };
    }
    case "stopped": {
      const reason = choice.reason.trim();
      if (!cadence.stopReasons.includes(reason)) return { refused: "Pick why contact stops from the list." };
      return { ...note, nurture: { step: state.step, stoppedAt: now, stopReason: reason } };
    }
    case "moved": {
      if (!/^\d{4}-(0[1-9]|1[0-2])-01$/.test(choice.month)) return { refused: "Pick a month." };
      if (choice.month < `${today.slice(0, 7)}-01`) return { refused: "Pick this month or a later one." };
      return { ...note, when: { on: choice.month }, nurture: null };
    }
    case "step": {
      const steps = cadence.steps.length;
      if (!Number.isInteger(choice.number) || choice.number < 1 || choice.number > steps) return { refused: `Pick one of the ${steps} steps.` };
      const at = cadenceStepOf(cadence, state.step);
      if (at.number === choice.number) return { refused: `It is at ${at.name} already.` };
      return { ...note, nurture: { step: positionAtStep(cadence, state.step, choice.number), stoppedAt: null, stopReason: null } };
    }
  }
}

const LAST = "9999-12-31";
const byDue = (a: NextStep, b: NextStep) => ((a.due ?? LAST) < (b.due ?? LAST) ? -1 : (a.due ?? LAST) > (b.due ?? LAST) ? 1 : 0);

/** The list for the reason chosen (null: any): those still contacted, by next contact, and those contact has stopped with, apart. */
export function nurtureList<T extends { lostReason: string | null; step: NextStep }>(rows: readonly T[], reason: string | null): { active: T[]; stopped: T[] } {
  const shown = rows.filter((r) => reason === null || r.lostReason === reason);
  return {
    // A contact still to make says how; one that has stopped does not.
    active: shown.filter((r) => r.step.how !== undefined).sort((a, b) => byDue(a.step, b.step)),
    stopped: shown.filter((r) => r.step.how === undefined),
  };
}

/** The reasons to filter by: those the profile offers now, then any older one still on a row. */
export function nurtureReasons(offered: readonly string[], rows: readonly { lostReason: string | null }[]): string[] {
  const others = rows.flatMap((r) => (r.lostReason && !offered.includes(r.lostReason) ? [r.lostReason] : [])).sort();
  return [...new Set([...offered, ...others])];
}

/** The board by month: this month and the next four, and any later one somebody's contact falls in. A late one is in this month; one with no date is not shown. */
export function lostMonths<T extends { step: NextStep }>(rows: readonly T[], today: string): { month: string; rows: T[] }[] {
  const thisMonth = `${today.slice(0, 7)}-01`;
  const monthOf = (due: string) => (due < thisMonth ? thisMonth : `${due.slice(0, 7)}-01`);
  const dated = rows.flatMap((r) => (r.step.due === null ? [] : [{ r, month: monthOf(r.step.due) }]));
  const shown = Array.from({ length: MONTHS_SHOWN }, (_, i) => addMonths(thisMonth, i));
  const months = [...new Set([...shown, ...dated.map((d) => d.month)])].sort();
  return months.map((month) => ({ month, rows: dated.filter((d) => d.month === month).map((d) => d.r) }));
}

/** The board by step: a column for each of the cadence's steps, each row at the step its next contact is (`at`; null for one contact has stopped with, which is not shown). */
export function lostSteps<T extends { at: number | null }>(cadence: Cadence, rows: readonly T[]): { number: number; rows: T[] }[] {
  return cadence.steps.map((_, i) => ({ number: i + 1, rows: rows.filter((r) => r.at === i + 1) }));
}

/**
 * An opportunity's consent to marketing email, from its people's: subscribed only when every one of
 * them agreed, so an email never reaches someone who did not. Null with nobody on record, which the
 * cadence reads as not agreed.
 */
export function everyonesConsent(values: readonly string[]): string | null {
  if (values.length === 0) return null;
  return values.find((v) => v !== "subscribed") ?? "subscribed";
}
