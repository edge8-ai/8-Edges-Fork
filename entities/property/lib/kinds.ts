// What the property lists call each kind of item and each date it counts by, in the words people
// use. The kinds and date kinds are the views' (property_items); a kind this map does not know shows
// as the view names it rather than disappearing.

const KIND_LABEL: Record<string, string> = {
  task: "Task",
  job: "Job",
  quote: "Quote",
  inspection: "Inspection",
  arrears: "Rent arrears",
  vacate: "Vacate",
  move_in: "Tenant move-in",
  renewal: "Renewal",
};

const DATE_KIND_LABEL: Record<string, string> = {
  due: "Due",
  booked: "Booked",
  // The day the rent is paid up to, part payments counted.
  paid_to: "Paid to",
  moves_out: "Moves out",
  moves_in: "Moves in",
  agreement_end: "Agreement ends",
  review: "Review due",
};

export const kindLabel = (kind: string) => KIND_LABEL[kind] ?? kind;
export const dateKindLabel = (dateKind: string) => DATE_KIND_LABEL[dateKind] ?? dateKind;

/** What every property card's subject type starts with, pins and must dos alike. */
export const PIN_SUBJECTS = "property:";

/**
 * The Workboard card subject a pin carries: property: and the item id's own prefix (task, job,
 * inspection, arrears, vacate, move_in, renewal). From the id, not the kind: a quote is a job that
 * has only been quoted, so its id is job:<id>, and its pin must survive the quote being approved
 * into a job.
 */
export const pinSubjectOf = (itemId: string) => `${PIN_SUBJECTS}${itemId.slice(0, itemId.indexOf(":"))}`;

/**
 * A must-do card's subject type. It shares the property: family, so the one-open-card index covers
 * it, but it is never a pin: the pin refresh skips it, and the must-do step touches nothing else. No
 * item id starts with "must:", so the two cannot collide.
 */
export const MUST_SUBJECT = "property:must";

/** The item a pin's subject points at, or null for a card that is not a property pin (a must-do card included). */
export function itemIdOfPin(subjectType: string | null, subjectId: string | null): string | null {
  if (!subjectType?.startsWith(PIN_SUBJECTS) || subjectType === MUST_SUBJECT || !subjectId) return null;
  return `${subjectType.slice(PIN_SUBJECTS.length)}:${subjectId}`;
}
