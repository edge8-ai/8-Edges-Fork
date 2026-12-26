// Who a contact typed on the form is. The form has one field for a name, a
// person's or a company's, so a company is told apart by the words its name
// carries; what is typed beside it is an email when it has an @, else a mobile.

const COMPANY_WORDS = /\b(pty|ltd|llc|limited|inc|incorporated|corp|corporation|gmbh|plc|jsc|trust|trustee|trustees|nominees|holdings|company|co)\b\.?/i;

/** A company, by its name: "Example Holdings Ltd", "The Example Family Trust". */
export function looksLikeCompany(name: string): boolean {
  return COMPANY_WORDS.test(name.trim());
}

/** What was typed in "Mobile or email". */
export function contactKind(contact: string | null | undefined): "email" | "phone" | "none" {
  const value = (contact ?? "").trim();
  if (value === "") return "none";
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return "email";
  return "phone";
}

type Typed = { name: string; contact: string; personId?: string };

/** Said when nobody typed can be reached: no mobile, no email and no company name. */
export const NO_ONE_TO_REACH = "Add a mobile or an email for at least one contact, or the company's name, so the opportunity has someone to reach.";

/** Whether this contact can be reached: named, and picked from the people on file, a company, or with a mobile or an email. */
export function canBeReached(contact: Typed): boolean {
  if (contact.name.trim() === "") return false;
  return Boolean(contact.personId) || looksLikeCompany(contact.name) || contactKind(contact.contact) !== "none";
}

/** Whether a deal's person or company is among them already: one picked from the people on file, a company, or one with an email. */
const hasItsParty = (contacts: readonly Typed[]) => contacts.some((c) => Boolean(c.personId) || looksLikeCompany(c.name) || contactKind(c.contact) === "email");

/** Whether they can be reached only by a mobile, so a form can say an email is wanted later. */
export function reachedByMobileOnly(contacts: readonly Typed[]): boolean {
  return !hasItsParty(contacts) && contacts.some(canBeReached);
}

/**
 * The contacts as they are saved. A deal needs a person or a company, so when none of them is one,
 * the first named contact with a mobile is marked `asPerson`: they go on file with no email yet.
 */
export function withOnePerson<T extends Typed>(contacts: readonly T[]): (T & { asPerson?: true })[] {
  const at = hasItsParty(contacts) ? -1 : contacts.findIndex((c) => c.name.trim() !== "" && contactKind(c.contact) === "phone");
  return contacts.map((c, i) => (i === at ? { ...c, asPerson: true as const } : (c as T & { asPerson?: true })));
}

/** A contact's mobile: what was typed or kept, when it is one, else the one typed beside the email. */
export function mobileOf(contact: { contact: string | null; mobile?: string }): string | null {
  if (contactKind(contact.contact) === "phone") return (contact.contact ?? "").trim();
  return contact.mobile?.trim() || null;
}
