import { diffDays } from "@/kernel/config/dates";
import { placeOf } from "./address";
import type { MustDo } from "./must";
import { days, lower, mustStep, type Phrasebook } from "./must-words";

// A must do's Workboard card, in words: its title, and the facts it carries in its metadata.

/** What a must do's Workboard card is called: "First arrears notice · 10 Example St, Sampleton". */
export const mustCardTitle = (book: Phrasebook, m: Pick<MustDo, "rule" | "stage" | "address">) => `${book.steps[mustStep(m)].card} · ${placeOf(m.address)}`;

/** Why a paused must do waits. The rules have one pause: an open task that names one of the agency's own words for it. */
const PAUSED_REASON = "an open task says to wait";

/** Why a must do is due on the day it is, counted from what its rule counts from: "day 5 of the arrears". Its card carries it. */
export function mustDueRule(book: Phrasebook, m: Pick<MustDo, "rule" | "stage" | "anchorOn" | "triggerOn" | "tickOn">): string {
  const day = diffDays(m.anchorOn, m.triggerOn);
  const step = mustStep(m);
  switch (step) {
    case "first_notice":
      return `day ${day} of the arrears`;
    case "second_notice":
    case "court": {
      // Each of these counts from the tick of the notice before it.
      const before = lower(book.steps[step === "court" ? "second_notice" : "first_notice"].label);
      return m.tickOn ? `${days(diffDays(m.tickOn, m.triggerOn))} after the ${before} was ticked` : `day ${day} of the arrears`;
    }
    case "final_report":
      return `day ${day} after move-out`;
    case "inspection_report":
      return `day ${day} after the inspection`;
    case "dispute":
      return `the day its task was opened in ${book.system}`;
  }
}

/** What a must do's card says about it beyond which one it is: its property, why it is due that day and, while it is paused, why it waits. */
export function mustCardFacts(book: Phrasebook, m: MustDo): Record<string, string> {
  return { ...(m.unitId ? { unit_id: m.unitId } : {}), due_rule: mustDueRule(book, m), ...(m.state === "paused" ? { paused: PAUSED_REASON } : {}) };
}
