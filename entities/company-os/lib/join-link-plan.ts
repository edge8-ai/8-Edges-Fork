// Join links (I2.299, ADR 0038): the rules and words of the New join link
// drawer, shared by the drawer and the create action so the "what will happen"
// box and what Create writes cannot disagree. The drawer reads its fields with
// NewJoinLinkInput, the schema the action parses with, so a field the browser
// accepts is one Create accepts. Client-safe: pure functions over the form's
// values, no server imports.
import { z } from "zod";
import { EMPLOYMENT_TYPE_LABEL, type EmploymentType } from "@/kernel/identity/employment-types";
import { isFreeMailDomain } from "@/kernel/identity/free-mail";
import { formatDate } from "@/kernel/ui/format";
import { baselineWords } from "./access-invite-plan";

/** The employment types a link may give. Temp and advisor are left out: nobody joins holding nothing. */
export const JOIN_LINK_TYPES = ["full_time", "part_time", "intern", "contract"] as const satisfies readonly EmploymentType[];
export type JoinLinkType = (typeof JOIN_LINK_TYPES)[number];

/** The expiry choices, the default first, as the drawer lists them. */
export const JOIN_LINK_DAYS = [7, 1, 3, 14, 30] as const;
/** The longest a link may live; company_os.join_links refuses more (join_links_expiry_window). */
export const MAX_JOIN_LINK_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

/** The same shape company_os.join_link_domains_valid accepts: lower-case, at least one dot. */
const DOMAIN = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;

export const NO_DOMAIN_REFUSAL = "Add at least one email domain. Only emails at these domains can join.";

/**
 * The allowed domains typed into "Who can join": separated by commas or spaces,
 * each lower-cased with any leading "@" dropped, duplicates removed. A free
 * mailbox (gmail.com) is refused, because a link that admits any Gmail address
 * admits anyone the link is forwarded to.
 */
export function parseDomains(text: string): { ok: true; domains: string[] } | { ok: false; error: string } {
  const domains = [
    ...new Set(
      text
        .split(/[\s,;]+/)
        .map((d) => d.trim().toLowerCase().replace(/^@+/, "").replace(/\.$/, ""))
        .filter(Boolean),
    ),
  ];
  if (domains.length === 0) return { ok: false, error: NO_DOMAIN_REFUSAL };
  const bad = domains.find((d) => !DOMAIN.test(d));
  if (bad) return { ok: false, error: `${bad} is not an email domain. Write it as example.com.` };
  const free = domains.find((d) => isFreeMailDomain(d));
  if (free) return { ok: false, error: `${free} is a personal mailbox domain, so anyone could join. Use your company's own domain.` };
  return { ok: true, domains };
}

/**
 * When a link made now for `days` days is made and stops, from one clock. Both
 * are written by the create action, so the database's
 * `expires_at - created_at <= 30 days` compares two values from the same clock
 * and a 30-day link is never refused for the milliseconds between the app's
 * clock and the database's now() (db-review on I2.299.2).
 */
export function joinLinkWindow(now: Date, days: number): { createdAt: string; expiresAt: string } {
  return { createdAt: now.toISOString(), expiresAt: new Date(now.getTime() + days * DAY_MS).toISOString() };
}

/** The most people one link may admit. */
export const MAX_JOIN_LINK_CAP = 10000;
export const MAX_JOIN_LINK_LABEL = 120;
const CAP_REFUSAL = "Up to must be at least 1, or empty for no limit.";

export const NewJoinLinkInput = z.object({
  label: z.string().trim().min(1, "Give the link a label.").max(MAX_JOIN_LINK_LABEL, `Keep the label under ${MAX_JOIN_LINK_LABEL} characters.`),
  employmentType: z.enum(JOIN_LINK_TYPES),
  // Typed as text in "Who can join", written as the list parseDomains reads from it.
  allowedDomains: z
    .string()
    .max(1000, "Name fewer domains.")
    .transform((text, ctx) => {
      const parsed = parseDomains(text);
      if (parsed.ok) return parsed.domains;
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: parsed.error });
      return z.NEVER;
    }),
  days: z.number().int().min(1).max(MAX_JOIN_LINK_DAYS, `A link lasts ${MAX_JOIN_LINK_DAYS} days at most.`),
  cap: z
    .number({ invalid_type_error: CAP_REFUSAL })
    .int(CAP_REFUSAL)
    .min(1, CAP_REFUSAL)
    .max(MAX_JOIN_LINK_CAP, `Up to is ${MAX_JOIN_LINK_CAP.toLocaleString("en-US")} people at most.`)
    .nullable(),
});
/** What Create writes: the parsed input, its domains a list. */
export type NewJoinLinkInput = z.output<typeof NewJoinLinkInput>;

/** What a link allows: the drawer previews it, the created state sums it up and the card lists it. */
export type JoinLinkTerms = { label: string; employmentType: JoinLinkType; allowedDomains: string[]; expiresAt: string; cap: number | null };

/** The New join link drawer's fields, as typed. */
export type JoinLinkForm = { label: string; employmentType: JoinLinkType; allowedDomains: string; days: number; upTo: string };

/** What Create sends for the drawer's fields: "Up to" left empty is no limit, and anything but a whole number fails the cap rule. */
export function joinLinkFormInput(form: JoinLinkForm): z.input<typeof NewJoinLinkInput> {
  const upTo = form.upTo.trim();
  const cap = upTo === "" ? null : /^\d+$/.test(upTo) ? Number(upTo) : Number.NaN;
  return { label: form.label, employmentType: form.employmentType, allowedDomains: form.allowedDomains, days: form.days, cap };
}

const firstRefusal = (error: z.ZodError) => error.issues[0]?.message ?? "Fill in the link.";

/**
 * The drawer's fields read with the create action's own schema. `preview` is
 * the link the "what will happen" box describes, once every field but the
 * label holds; `ready` is whether Create may run; `refusal` is the first rule a
 * field breaks. A blank label refuses Create without a word, since the drawer
 * opens with it blank.
 */
export function readJoinLinkForm(form: JoinLinkForm, now: Date): { preview: JoinLinkTerms | null; ready: boolean; refusal: string | null } {
  const input = joinLinkFormInput(form);
  const terms = NewJoinLinkInput.omit({ label: true }).safeParse(input);
  if (!terms.success) return { preview: null, ready: false, refusal: firstRefusal(terms.error) };
  const { employmentType, allowedDomains, days, cap } = terms.data;
  const preview = { label: form.label.trim(), employmentType, allowedDomains, expiresAt: joinLinkWindow(now, days).expiresAt, cap };
  const whole = NewJoinLinkInput.safeParse(input);
  if (whole.success) return { preview, ready: true, refusal: null };
  return { preview, ready: false, refusal: form.label.trim() === "" ? null : firstRefusal(whole.error) };
}

/** What a joiner holds the moment they finish: the baseline their type gives, and no roles. */
export const joinsHolding = (type: string) => `${baselineWords(type)} and no roles`;

export const typeLabel = (t: string) => EMPLOYMENT_TYPE_LABEL[t as EmploymentType] ?? t;
export const domainsLabel = (domains: string[]) => domains.map((d) => `@${d}`).join(", ");
/** "@example.com", or "@example.com or @example.org": the drawer's steps and the join form's hint read it. */
export const domainsOr = (domains: readonly string[]) => {
  const at = domains.map((d) => `@${d}`);
  return at.length <= 1 ? at.join("") : `${at.slice(0, -1).join(", ")} or ${at[at.length - 1]}`;
};

/** The card's Joined column: "2 of 20", or "0, no limit". */
export function usedLabel(useCount: number, cap: number | null): string {
  return cap === null ? `${useCount}, no limit` : `${useCount} of ${cap}`;
}

/** The drawer's "What will happen when you create it" list. */
export function joinLinkSteps(t: JoinLinkTerms): string[] {
  const until = formatDate(t.expiresAt);
  // "an", because the address is read "at edge8.ai".
  return [
    "You get a link to share. It is shown once.",
    `Anyone who opens it and gives an ${domainsOr(t.allowedDomains)} email is emailed a link to finish joining.`,
    `When they open that, they join as ${typeLabel(t.employmentType)} holding ${joinsHolding(t.employmentType)}, and wait under Joined by link for you to confirm.`,
    t.cap === null
      ? `The link stops working on ${until}, or when you revoke it.`
      : `The link stops working on ${until}, after ${t.cap} ${t.cap === 1 ? "person" : "people"}, or when you revoke it.`,
  ];
}

/** The created state's summary under the link's label. */
export function joinLinkSummary(t: JoinLinkTerms): string[] {
  const until = formatDate(t.expiresAt);
  return [
    `Joins as ${typeLabel(t.employmentType)}, holding ${joinsHolding(t.employmentType)}`,
    `Emails at ${domainsLabel(t.allowedDomains)}`,
    t.cap === null ? `Works until ${until}, for any number of people` : `Works until ${until}, for up to ${t.cap} ${t.cap === 1 ? "person" : "people"}`,
  ];
}
