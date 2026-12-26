// When an open opportunity is due, and whose list it is on. It is due on its
// next follow-up date, or on the first working day of the month the customer
// chose ("call me in February"), whichever comes first. The month brings it
// back once: a call, email or note logged on or after that day has answered it.

/**
 * The follow-up date, or the day that brings it back once, whichever comes first, and which of the
 * two it is. Null when neither is left.
 */
export function dueBy(
  nextFollowUpOn: string | null,
  comesBackOn: string | null,
  lastActivityOn: string | null,
): { on: string; reason: "follow_up" | "timing" } | null {
  const back = comesBackOn !== null && lastActivityOn !== null && lastActivityOn >= comesBackOn ? null : comesBackOn;
  if (back !== null && (nextFollowUpOn === null || back <= nextFollowUpOn)) return { on: back, reason: "timing" };
  return nextFollowUpOn === null ? null : { on: nextFollowUpOn, reason: "follow_up" };
}

/** Whose opportunities a list holds: everyone's, those nobody is assigned included, or one person's. */
export const EVERYONE = Object.freeze({ everyone: true as const });
export type Whose = string | null | typeof EVERYONE;

/** Whether `whose` covers an opportunity this person holds (null: nobody is assigned). With no person, it covers none. */
export const covers = (whose: Whose, ownerId: string | null): boolean => whose === EVERYONE || (typeof whose === "string" && ownerId === whose);
