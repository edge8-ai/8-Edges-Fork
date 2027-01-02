import type { SalesProfile } from "../profile";

// The company's own fields on an opportunity (a quote, a survey date, a link to
// the drawings), as typed and as kept. Money is kept in cents, a month as its
// first day, and a tick as true; a field cleared is kept as null, so a stage
// that needs it asks for it again.

export type ProfileField = SalesProfile["fields"][number];
export type FieldValue = string | number | boolean | null;

/** Whether this is a day on the calendar, as "2027-02-01". */
export function isDay(text: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const at = Date.parse(`${text}T00:00:00Z`);
  // The 30th of February parses as a day in March, so it must read back as what was typed.
  return !Number.isNaN(at) && new Date(at).toISOString().slice(0, 10) === text;
}

const isWebLink = (text: string): boolean => {
  if (!/^https?:\/\//i.test(text)) return false;
  try {
    return new URL(text).hostname.includes(".");
  } catch {
    return false;
  }
};

/** What was typed, as it is kept, or why it is not this field's kind of thing. */
export function checkFieldValue(field: ProfileField, typed: string | boolean): { ok: true; value: FieldValue } | { ok: false; error: string } {
  if (field.type === "yes") return { ok: true, value: typed === true ? true : null };
  const text = typeof typed === "string" ? typed.trim() : "";
  if (text === "") return { ok: true, value: null };
  switch (field.type) {
    case "money": {
      const digits = text.replace(/[^\d.,-]/g, "").replace(/,/g, "");
      const refused = { ok: false as const, error: `${field.label} is an amount, such as 12,500.` };
      if (!/^\d+(\.\d{1,2})?$/.test(digits)) return refused;
      const cents = Math.round(Number(digits) * 100);
      return Number.isSafeInteger(cents) ? { ok: true, value: cents } : refused;
    }
    case "date":
      return isDay(text) ? { ok: true, value: text } : { ok: false, error: "Pick a day." };
    case "month":
      return isDay(text) && text.endsWith("-01") ? { ok: true, value: text } : { ok: false, error: "Pick a month." };
    case "link":
      return isWebLink(text) ? { ok: true, value: text } : { ok: false, error: `${field.label} is a link, starting with https.` };
    case "text":
      return text.length <= 2000 ? { ok: true, value: text } : { ok: false, error: `${field.label} is too long. Keep it under 2,000 characters.` };
  }
}
