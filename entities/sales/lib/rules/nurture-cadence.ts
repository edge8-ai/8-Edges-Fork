import { shiftMonth } from "@/kernel/config/dates";
import type { SalesProfile } from "../profile";
import { workdayOnOrAfter } from "./next-follow-up";

// How a lost opportunity is kept in touch with. The profile's cadence says the
// steps, how many months apart they come, where it repeats from, what each step
// says and by which reason, and when contact stops by itself. Each step counts
// from the last contact, so a late one moves the rest. An email step goes only
// to someone who agreed to marketing email; anyone else gets a call. Contact
// stops when someone stops it, or after so many months with no reply.

export type Cadence = NonNullable<SalesProfile["cadence"]>;
type Channel = Cadence["steps"][number]["how"];

/** What the cadence reads of a lost opportunity. Dates are days, "2026-12-08". */
export type NurtureFacts = {
  /** The day it was lost. */
  leftOn: string;
  /** Contacts made since, so far. */
  step: number;
  /** The last call, email, text or note logged. */
  lastContactOn: string | null;
  /** The last time the person was reached. */
  lastReplyOn: string | null;
  /** Why it was lost. */
  reason: string | null;
  /** people.marketing_consent; only "subscribed" may be emailed. */
  marketingConsent: string | null;
  stoppedAt: string | null;
  stopReason: string | null;
  /** The day the next contact was moved to by hand. Null: the cadence's day. */
  movedTo: string | null;
};

export type NurtureNext =
  | { stopped: false; number: number; name: string; how: Channel; say: string; dueOn: string }
  | { stopped: true; why: string };

const monthsWords = (n: number) => `${n} ${n === 1 ? "month" : "months"}`;

/** `iso` moved by whole months, the day kept or the month's last ("2027-01-31" + 1 is "2027-02-28"). */
export function addMonths(iso: string, months: number): string {
  const { y, m } = shiftMonth({ y: Number(iso.slice(0, 4)), m: Number(iso.slice(5, 7)) - 1 }, months);
  const day = Math.min(Number(iso.slice(8, 10)), new Date(Date.UTC(y, m + 1, 0)).getUTCDate());
  return `${y}-${String(m + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** Which step the contact at this position is (0 is the first ever), counted from 0. */
function stepAt(cadence: Cadence, position: number): number {
  const steps = cadence.steps.length;
  if (position < steps) return position;
  const from = cadence.repeatFrom - 1;
  return from + ((position - steps) % (steps - from));
}

/** The step a contact at this position is, as a list shows it ("2 of 3: Ideas by email"). */
export function cadenceStepOf(cadence: Cadence, position: number): { number: number; name: string } {
  const index = stepAt(cadence, Math.max(0, position));
  return { number: index + 1, name: cadence.steps[index].name };
}

/** The line a contact at this position logs: "First call: done.", "Second call: no answer.", "Ideas by email: emailed." */
export function cadenceContactLine(cadence: Cadence, position: number, how: "call" | "text" | "email", reached: boolean): string {
  return `${cadenceStepOf(cadence, position).name}: ${how === "email" ? "emailed" : reached ? "done" : "no answer"}.`;
}

/**
 * The count of contacts that puts the next one at this step (from 1), set by hand. The round the
 * person is in stays: in the first round a step is its own place; after it the repeating steps come
 * round again, so each is that step of the person's round, and a step before them, which never comes
 * back, starts the cadence again.
 */
export function positionAtStep(cadence: Cadence, position: number, number: number): number {
  const steps = cadence.steps.length;
  const from = cadence.repeatFrom - 1;
  const at = Math.max(0, position);
  if (at < steps || number - 1 < from) return number - 1;
  const roundStart = at - ((at - steps) % (steps - from));
  return roundStart + (number - 1 - from);
}

/** The steps and when each comes, as drawn above the list. */
export function cadenceOverview(cadence: Cadence): { number: number; name: string; how: Channel; when: string }[] {
  return cadence.steps.map((step, i) => {
    const when = i === 0 ? `${monthsWords(step.months)} after it is lost` : `${monthsWords(step.months)} later`;
    const last = i === cadence.steps.length - 1;
    return { number: i + 1, name: step.name, how: step.how, when: last ? `${when}, then repeat from ${cadence.repeatFrom}` : when };
  });
}

/** The next contact, or why contact has stopped. */
export function nurtureCadence(cadence: Cadence, facts: NurtureFacts, today: string, holidays: ReadonlySet<string>): NurtureNext {
  if (facts.stoppedAt !== null) return { stopped: true, why: facts.stopReason ?? "Contact stopped" };
  const lastReply = facts.lastReplyOn !== null && facts.lastReplyOn > facts.leftOn ? facts.lastReplyOn : facts.leftOn;
  if (addMonths(lastReply, cadence.noReplyMonths) <= today) return { stopped: true, why: `No reply in ${monthsWords(cadence.noReplyMonths)}` };

  const position = Math.max(0, facts.step);
  const index = stepAt(cadence, position);
  const step = cadence.steps[index];
  const from = position === 0 || facts.lastContactOn === null || facts.lastContactOn < facts.leftOn ? facts.leftOn : facts.lastContactOn;
  // The first repeat follows the last step, and has a wait of its own; the steps after it keep theirs.
  const repeats = position >= cadence.steps.length && index === cadence.repeatFrom - 1;
  const byCall = step.how === "Email" && facts.marketingConsent !== "subscribed";
  const words = ((facts.reason !== null && Object.hasOwn(cadence.wordsByReason, facts.reason) ? cadence.wordsByReason[facts.reason] : undefined) ?? cadence.words)[index];
  return {
    stopped: false,
    number: index + 1,
    name: step.name,
    how: byCall ? "Call" : step.how,
    say: byCall ? (words.sayByCall ?? words.say) : words.say,
    dueOn: facts.movedTo ?? workdayOnOrAfter(addMonths(from, repeats ? cadence.repeatMonths : step.months), holidays),
  };
}
