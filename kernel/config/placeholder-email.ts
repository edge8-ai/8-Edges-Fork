// company_os.people needs an email, and some people are known by a phone number
// only. Such a person carries a placeholder address of their own, and this is
// the one rule that tells it from a real one, so nothing is ever sent to it and
// no screen shows it.

const PLACEHOLDER = /^no-email\+|@edge8\.local$/i;

/** A new placeholder. The column is unique, so each carries an id of its own. */
export function placeholderEmail(): string {
  return `no-email+${globalThis.crypto.randomUUID()}@edge8.local`;
}

/** Whether an address is the placeholder (or anything on its domain), not one to write to. */
export function isPlaceholderEmail(email: string | null | undefined): boolean {
  return PLACEHOLDER.test((email ?? "").trim());
}
