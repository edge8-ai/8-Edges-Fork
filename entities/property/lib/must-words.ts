import { z } from "zod";
import { dayMonth, diffDays } from "@/kernel/config/dates";
import { placeOf, suburbOf } from "./address";
import type { MustDo, MustDos } from "./must";

// Must do, in words: what a step is called, the group it sits in, its row, its clock, and what the
// tick answers when the property system still shows it open. This only says; must.ts orders.
//
// What a step is called differs by place and by agency: a form has a number, a notice has a legal
// name. So the words here are plain ones, and an agency's own come from its rule
// (property_rules.settings.words) and take the place of these one by one. No form number and no
// section of an Act is written here.

/** The step a must do asks for: one per rule, and one per stage of the arrears chain. Must do is grouped by it. */
export type MustStep = "first_notice" | "second_notice" | "court" | "final_report" | "inspection_report" | "dispute";

export const mustStep = (m: Pick<MustDo, "rule" | "stage">): MustStep =>
  m.rule !== "arrears" ? m.rule : m.stage >= 3 ? "court" : m.stage === 2 ? "second_notice" : "first_notice";

/** What an agency may say in its own words about one step. `{system}` is the property system's name. */
const OwnWords = z
  .object({
    /** What the step is called. */
    label: z.string().trim().min(1),
    /** What its Workboard card is called, when that says more, such as the form's number. */
    card: z.string().trim().min(1),
    /** The group's heading: the thing to do. */
    title: z.string().trim().min(1),
    /** The same as a sentence, with where to tick it. */
    action: z.string().trim().min(1),
    /** A line for the group about the rule, in place of the one counted from its days. */
    why: z.string().trim().min(1),
    /** What to do when the property system still shows it open. */
    still_open: z.string().trim().min(1),
  })
  .partial();
type OwnWords = z.infer<typeof OwnWords>;

const STEPS = ["first_notice", "second_notice", "court", "final_report", "inspection_report", "dispute"] as const satisfies readonly MustStep[];

/** A rule's own words, by step. One that is malformed is left out, and the plain words stand: a typing slip in a setting must not take the list down. */
function ownWordsOf(settings: Record<string, unknown>): Partial<Record<MustStep, OwnWords>> {
  const words = settings.words;
  if (!words || typeof words !== "object") return {};
  const out: Partial<Record<MustStep, OwnWords>> = {};
  for (const step of STEPS) {
    const parsed = OwnWords.safeParse((words as Record<string, unknown>)[step]);
    if (parsed.success) out[step] = parsed.data;
  }
  return out;
}

type StepWords = { label: string; card: string; title: string; action: string; why: string | null; stillOpen: string; tick: string; one: string; many: string };

const PLAIN: Record<MustStep, Omit<StepWords, "card" | "why">> = {
  first_notice: {
    label: "First arrears notice",
    title: "Send the first arrears notice",
    action: "Send the first arrears notice, then tick it in {system}",
    stillOpen: "On the arrears task, tick the first notice, then tick it here again.",
    tick: "Sent",
    one: "tenant",
    many: "tenants",
  },
  second_notice: {
    label: "Second arrears notice",
    title: "Send the second arrears notice",
    action: "Send the second arrears notice, then tick it in {system}",
    stillOpen: "On the arrears task, tick the second notice, then tick it here again.",
    tick: "Sent",
    one: "tenant",
    many: "tenants",
  },
  court: {
    label: "Court",
    title: "The second notice has run out: talk to the owner about court",
    action: "Talk to the owner about court, then tick it in {system}",
    stillOpen: "On the arrears task, tick the court step, then tick it here again.",
    tick: "Done",
    one: "tenant",
    many: "tenants",
  },
  final_report: {
    label: "Final report",
    title: "Send the final report to the tenant",
    action: "Send the final report to the tenant",
    stillOpen: "On the vacate task, tick the final report, then tick it here again. A published final inspection also clears it, at the next sync.",
    tick: "Sent",
    one: "tenancy",
    many: "tenancies",
  },
  inspection_report: {
    label: "Inspection report",
    title: "Send the inspection report to the owner",
    action: "Send the inspection report to the owner",
    stillOpen: "Publish the report in {system}. It clears at the next sync.",
    tick: "Sent",
    one: "inspection",
    many: "inspections",
  },
  dispute: {
    label: "Bond dispute",
    title: "Answer the bond dispute",
    action: "Answer the bond dispute by the days its notice gives",
    stillOpen: "Close the dispute's task in {system} once it has been decided, then tick it here again.",
    tick: "Done",
    one: "bond",
    many: "bonds",
  },
};

/** Every word the lists use: the plain ones, and the agency's own over them. */
export type Phrasebook = { system: string; steps: Record<MustStep, StepWords>; money: (n: number) => string };

/**
 * The words for one agency. `system` is the property system's name (its adapter says it). Money is
 * written in the arrears rule's `currency`; an agency that has not set one reads a bare number.
 */
export function phrasebook(system: string, rules: readonly { rule_key: string; settings: Record<string, unknown> }[]): Phrasebook {
  const own: Partial<Record<MustStep, OwnWords>> = Object.assign({}, ...rules.map((r) => ownWordsOf(r.settings)));
  const named = (text: string) => text.replaceAll("{system}", system);
  const steps = Object.fromEntries(
    STEPS.map((step) => {
      const plain = PLAIN[step];
      const mine = own[step] ?? {};
      const label = mine.label ?? plain.label;
      const words: StepWords = {
        ...plain,
        label,
        card: mine.card ?? label,
        title: named(mine.title ?? plain.title),
        action: named(mine.action ?? plain.action),
        why: mine.why ? named(mine.why) : null,
        stillOpen: named(mine.still_open ?? plain.stillOpen),
      };
      return [step, words];
    }),
  ) as Record<MustStep, StepWords>;
  return { system, steps, money: moneyIn(rules.find((r) => r.rule_key === "arrears")?.settings.currency) };
}

function moneyIn(currency: unknown): (n: number) => string {
  const whole = { maximumFractionDigits: 0 };
  if (typeof currency === "string" && /^[A-Z]{3}$/.test(currency)) {
    const format = new Intl.NumberFormat("en-GB", { style: "currency", currency, currencyDisplay: "narrowSymbol", ...whole });
    return (n) => format.format(n);
  }
  const bare = new Intl.NumberFormat("en-GB", whole);
  return (n) => bare.format(n);
}

/** "1 day", "4 days". */
export const days = (n: number) => `${n} ${n === 1 ? "day" : "days"}`;
const join = (parts: (string | null | undefined | false)[]) => parts.filter(Boolean).join(" · ");
/** A step's name inside a sentence. */
export const lower = (label: string) => label.charAt(0).toLowerCase() + label.slice(1);

/** What a must do is called, in a line that names it. */
export const mustDoLabel = (book: Phrasebook, m: Pick<MustDo, "rule" | "stage">) => book.steps[mustStep(m)].label;

/** What is due, by step, the most first and a tie in the steps' own order: "3 first arrears notices · 2 final reports". Nothing due says nothing. */
export function mustKindsLine(book: Phrasebook, due: readonly Pick<MustDo, "rule" | "stage">[]): string {
  const count = new Map<MustStep, number>();
  for (const m of due) count.set(mustStep(m), (count.get(mustStep(m)) ?? 0) + 1);
  return [...count]
    .sort(([a, x], [b, y]) => y - x || STEPS.indexOf(a) - STEPS.indexOf(b))
    .map(([step, n]) => {
      const one = step === "court" ? "court step" : lower(book.steps[step].label);
      return `${n} ${one}${n === 1 ? "" : "s"}`;
    })
    .join(" · ");
}

/** An arrears round waiting for its next step, in one line: the second notice after the first, then court after the second. */
export function waitingText(book: Phrasebook, m: Pick<MustDo, "rule" | "stage" | "tickOn" | "triggerOn">): string {
  const next = mustStep(m);
  const ticked = book.steps[next === "court" ? "second_notice" : "first_notice"].label;
  if (!m.tickOn) return `${ticked} ticked in this round`;
  const then = next === "court" ? "the court step is due from" : `${lower(book.steps.second_notice.label)} possible from`;
  return `${ticked} ticked ${dayMonth(m.tickOn)} · ${then} ${dayMonth(m.triggerOn)}`;
}

/** The line an arrears item in the list carries while its round waits for its next step, by item id. */
export function waitingNotes(book: Phrasebook, must: MustDos): Map<string, string> {
  return new Map(must.waiting.filter((m) => m.rule === "arrears").map((m) => [`arrears:${m.recordId}`, waitingText(book, m)]));
}

/** Whose it is, before a note's line, when the row names one. */
const ownerPrefix = (m: MustDo) => (m.ownerName ? `${m.ownerName}: ` : "");

const comingUp = (book: Phrasebook, m: MustDo, what: string, verb: "joins" | "join") =>
  `${ownerPrefix(m)}${mustDoLabel(book, m)}: ${what} ${verb} Must do on ${dayMonth(m.triggerOn)}`;

/** A must do joining the list soon. */
export const soonText = (book: Phrasebook, m: MustDo) => comingUp(book, m, suburbOf(m.address), "joins");

/**
 * Coming up, one line per owner, step, suburb and day. Two in one suburb on one day read as one line
 * with a count, never as the same line twice.
 */
export function soonLines(book: Phrasebook, soon: readonly MustDo[]): { key: string; text: string; one: MustDo | null }[] {
  const groups = new Map<string, MustDo[]>();
  for (const m of soon) {
    const key = [m.ownerName ?? "", mustDoLabel(book, m), suburbOf(m.address), m.triggerOn].join("|");
    groups.set(key, [...(groups.get(key) ?? []), m]);
  }
  return [...groups].map(([key, ms]) => ({
    key,
    // A line about one property opens it; a line about several opens none.
    one: ms.length === 1 ? ms[0] : null,
    text:
      ms.length === 1
        ? soonText(book, ms[0])
        : comingUp(book, ms[0], `${ms.length} ${ms[0].rule === "inspection_report" ? "inspections" : "tenancies"} in ${suburbOf(ms[0].address)}`, "join"),
  }));
}

/** A paused round, by its street: a suburb alone could be two tenancies. */
export const pausedText = (m: MustDo) => ownerPrefix(m) + join([placeOf(m.address), m.daysBehind !== null && `${days(m.daysBehind)} behind`]);

export type MustDoText = {
  label: string;
  /** The one thing to do, as a sentence. */
  action: string;
  /** The street and suburb: what the row leads with. */
  place: string;
  /** Who and how much: the tenant, days behind and amount, or the day it is counted from. */
  meta: string;
  /** Why the list thinks it is outstanding. */
  evidence: string;
  clock: string;
  clockSub: string;
  /** Past its legal deadline: said with a mark as well as in the clock. */
  legalPassed: boolean;
};

/** How late it is: the legal deadline once it has come, else the agency's own day. */
function clockOf(m: MustDo): Pick<MustDoText, "clock" | "clockSub" | "legalPassed"> {
  if (m.daysPastLegal !== null && m.daysPastLegal > 0) {
    return { clock: `${days(m.daysPastLegal)} past the legal deadline`, clockSub: m.legalDeadlineOn ? `It was ${dayMonth(m.legalDeadlineOn)}` : "", legalPassed: true };
  }
  const plain = { legalPassed: false, clockSub: "" };
  if (m.daysPastLegal === 0) return { ...plain, clock: "Legal deadline today" };
  if (m.daysPastTrigger < 0) return { ...plain, clock: `Due ${dayMonth(m.triggerOn)}` };
  const since = m.daysPastTrigger === 0 ? null : m.daysPastTrigger === 1 ? "yesterday" : `${days(m.daysPastTrigger)} ago`;
  const clockSub = join([since, m.legalDeadlineOn && `legal deadline ${dayMonth(m.legalDeadlineOn)}`]);
  const step = mustStep(m);
  // A dispute has no day of its own, so its clock is how long it has been open.
  if (step === "dispute") return { ...plain, clock: since ? `Open since ${dayMonth(m.triggerOn)}` : "Opened today", clockSub };
  if (step === "first_notice") {
    const day = diffDays(m.anchorOn, m.triggerOn);
    return { ...plain, clock: since ? `Due since day ${day}` : `Due today, day ${day}`, clockSub };
  }
  return { ...plain, clock: since ? `Due since ${dayMonth(m.triggerOn)}` : "Due today", clockSub };
}

/** A must do in words: what it is, what to do, where, who, why the list thinks so, and its clock. */
export function mustDoText(book: Phrasebook, m: MustDo): MustDoText {
  const step = mustStep(m);
  const words = book.steps[step];
  const base = { label: words.label, action: words.action, place: placeOf(m.address), ...clockOf(m) };
  const dayOf = `day ${diffDays(m.anchorOn, m.triggerOn) + m.daysPastTrigger}`;
  const behind = join([m.tenantName, m.daysBehind !== null && `${days(m.daysBehind)} behind`, m.amount !== null && book.money(m.amount)]);
  const first = book.steps.first_notice.label;

  switch (step) {
    case "first_notice":
      if (m.evidence === "no_task") {
        return {
          ...base,
          action: `Start the arrears task, then ${lower(words.title)}`,
          meta: behind,
          evidence: `No arrears task in ${book.system} yet: start one, then send the notice`,
        };
      }
      return {
        ...base,
        meta: behind,
        evidence:
          m.evidence === "earlier_round_tick" && m.tickOn
            ? `${first} last ticked ${dayMonth(m.tickOn)}, in an earlier round`
            : `Arrears task open, ${lower(first)} not ticked`,
      };
    case "second_notice":
      return { ...base, meta: behind, evidence: waitingText(book, m) };
    case "court":
      return { ...base, meta: behind, evidence: join([m.tickOn && `${book.steps.second_notice.label} ticked ${dayMonth(m.tickOn)}`, "tenant still behind"]) };
    case "final_report":
      return {
        ...base,
        meta: join([m.tenantName, `moved out ${dayMonth(m.anchorOn)}`, dayOf]),
        evidence: `${m.evidence === "no_task" ? "No vacate task open" : `${words.label} not ticked`}, final inspection not published`,
      };
    case "dispute":
      return { ...base, meta: join([m.tenantName, `opened ${dayMonth(m.anchorOn)}`]), evidence: `Its task is open in ${book.system}` };
    case "inspection_report":
      return {
        ...base,
        meta: join([`inspected ${dayMonth(m.anchorOn)}`, dayOf]),
        evidence: m.evidence === "still_booked" ? `Still booked in ${book.system} after its date: send the report, or fix the inspection` : `Report not published in ${book.system}`,
      };
  }
}

export type MustGroup = {
  step: MustStep;
  title: string;
  /** The rule and the law behind it, said once for the group instead of on every row. */
  sub: string;
  /** How many, and for arrears how much is owed. */
  tally: string;
  /** The word on each row's tick: Sent, or Done. */
  tick: string;
  rows: MustDo[];
};

function groupSub(book: Phrasebook, step: MustStep, m: MustDo): string {
  const own = book.steps[step].why;
  if (own) return own;
  const section = m.legalSection ? ` (${m.legalSection})` : "";
  const day = diffDays(m.anchorOn, m.triggerOn);
  const legalDay = m.legalDeadlineOn ? ` The legal deadline is day ${diffDays(m.anchorOn, m.legalDeadlineOn)}${section}.` : "";
  switch (step) {
    case "first_notice":
      return `Rent is ${day} or more days behind. The rule: this notice on day ${day}${section}.`;
    case "second_notice":
      return `The first notice has run out and the tenant is still behind${section}.`;
    case "court":
      return `The second notice has run out and the tenant is still behind${section}.`;
    case "final_report":
      return `The rule: day ${day} after move-out.${legalDay}`;
    case "inspection_report":
      return `The rule: day ${day} after the inspection.${legalDay}`;
    case "dispute":
      return `The reply is due by the days its notice gives${section}.`;
  }
}

function tallyOf(book: Phrasebook, step: MustStep, rows: MustDo[]): string {
  const n = `${rows.length} ${rows.length === 1 ? book.steps[step].one : book.steps[step].many}`;
  const owed = rows.reduce((sum, m) => sum + (m.amount ?? 0), 0);
  return owed > 0 ? `${n} · ${book.money(owed)} behind` : n;
}

/**
 * The due must dos, grouped by the step they ask for. The rows keep the list's order, and a group
 * sits where its first row does, so a step past its legal deadline still leads the page.
 */
export function mustGroups(book: Phrasebook, due: readonly MustDo[]): MustGroup[] {
  const by = new Map<MustStep, MustDo[]>();
  for (const m of due) by.set(mustStep(m), [...(by.get(mustStep(m)) ?? []), m]);
  return [...by].map(([step, rows]) => ({
    step,
    title: book.steps[step].title,
    sub: groupSub(book, step, rows[0]),
    tally: tallyOf(book, step, rows),
    tick: book.steps[step].tick,
    rows,
  }));
}

/**
 * The tick's answer when the property system still shows the step open: which must do, and the step
 * to take there. An arrears round with no task has no step to tick yet, so it says to start one.
 */
export function stillOpenText(book: Phrasebook, m: MustDo): string {
  const step = mustStep(m);
  const hint =
    step === "first_notice" && m.evidence === "no_task"
      ? "Start the arrears task there, send the notice and tick its step, then tick it here again."
      : book.steps[step].stillOpen;
  return `${book.system} still shows this open: ${book.steps[step].label}, ${placeOf(m.address)}. ${hint}`;
}
