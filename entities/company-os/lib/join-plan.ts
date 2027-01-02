// Joining through a link (I2.299.4, ADR 0038): what the join page's two public
// steps do, decided from what the server read. Submit (the form) and Finish
// (the button behind the emailed link) both ask this planner, so they cannot
// disagree about who may join, and every refusal is the same sentence, so the
// page cannot be used to learn who works here or why someone was refused.
// Client-safe: pure functions and the page's words, no server imports.
import { z } from "zod";
import { ORG_NAME } from "@/kernel/config/organisation";
import { domainsOr } from "./join-link-plan";

/** The one refusal, for every reason a link or an email cannot join. */
export const JOIN_REFUSAL = "This link no longer works. It may have expired or been turned off, or this email cannot join with it.";
/** The refusal card's heading and body: the sentence above, split where the card splits it. */
export const JOIN_REFUSAL_HEAD = "This link no longer works.";
export const JOIN_REFUSAL_BODY = "It may have expired or been turned off, or this email cannot join with it.";
/**
 * The only answer that differs. It is given only on Finish, after the person
 * has opened the email sent to the address, so it tells them nothing they do
 * not know.
 */
export const ALREADY_ON_TEAM = "You are already on the team. Sign in to open your workspace.";

/**
 * The workspace a join link opens, named from NEXT_PUBLIC_ORG_NAME. Null when
 * that is unset: there is no fallback, because a default is how one company's
 * name reaches another's instance (kernel/config/organisation.ts).
 */
export const JOIN_WORKSPACE = ORG_NAME ? `${ORG_NAME} Team` : null;
/** The join page's browser-tab title. */
export const JOIN_PAGE_TITLE = JOIN_WORKSPACE ? `Join · ${JOIN_WORKSPACE}` : "Join your team";

/** How long the emailed link works, and how often one address may be sent one. */
export const JOIN_EMAIL_HOURS = 1;
export const JOIN_EMAIL_EVERY_MINUTES = 10;

/** A link's state as the planner reads it; only "live" lets anyone through. */
export type JoinLinkState = "live" | "unknown" | "revoked" | "expired" | "full";

/**
 * Who an email already is, read on Finish only. Submit never reads it, so the
 * form answers the same for a colleague's address as for a stranger's.
 *
 * - staff: a team row in a status that opens the Team pages (PORTAL_STATUSES)
 * - left: a team row that is terminated or alumni, and none that is current
 * - login: a login that is not staff (a client portal user, say)
 * - contact: a People record with no team row and no login (a CRM contact)
 * - nobody: no People record and no login
 */
export type Identity = "staff" | "left" | "login" | "contact" | "nobody";

export type SubmitFacts = {
  step: "submit";
  link: JoinLinkState;
  /** The email's domain is one the link allows. */
  domainAllowed: boolean;
  /** A join email went to this address in the last JOIN_EMAIL_EVERY_MINUTES minutes. */
  recentlySent: boolean;
};

export type FinishFacts = {
  step: "finish";
  link: JoinLinkState;
  /** The sealed token from the email is ours, untouched and still within its hour. */
  believed: boolean;
  /** The token names the link the page was opened from. */
  sameLink: boolean;
  domainAllowed: boolean;
  /**
   * Who the email already is; null when it was not read, which Finish does only
   * for a believed token for this link at an allowed domain. Null is refused, so
   * reordering the checks can never turn an unread email into a join.
   */
  identity: Identity | null;
  /**
   * This address was removed from this link (I2.299.5's Remove) at or after the
   * moment the token was issued. A Remove keeps the People record, so without
   * this the address reads as a contact and the same email would let them back.
   */
  removedSinceIssued: boolean;
};

export type JoinFacts = SubmitFacts | FinishFacts;

type Refused = { outcome: "refused"; message: typeof JOIN_REFUSAL };
export type SubmitPlan =
  | Refused
  /** Email the sealed link. */
  | { outcome: "send" }
  /** One went out minutes ago: show "check your email" and send nothing. */
  | { outcome: "already-sent" };
export type FinishPlan =
  | Refused
  /** They are on the team already: write nothing. */
  | { outcome: "sign-in"; message: typeof ALREADY_ON_TEAM }
  /** Join, reusing their People record or making one. */
  | { outcome: "join"; person: "reuse" | "new" };
export type JoinPlan = SubmitPlan | FinishPlan;

const REFUSED: Refused = { outcome: "refused", message: JOIN_REFUSAL };

export function joinPlan(facts: SubmitFacts): SubmitPlan;
export function joinPlan(facts: FinishFacts): FinishPlan;
export function joinPlan(facts: JoinFacts): JoinPlan {
  if (facts.step === "finish" && !facts.believed) return REFUSED;
  if (facts.step === "finish" && !facts.sameLink) return REFUSED;
  if (facts.link !== "live") return REFUSED;
  if (!facts.domainAllowed) return REFUSED;
  if (facts.step === "submit") return facts.recentlySent ? { outcome: "already-sent" } : { outcome: "send" };
  if (facts.removedSinceIssued) return REFUSED;
  switch (facts.identity) {
    case "staff":
      return { outcome: "sign-in", message: ALREADY_ON_TEAM };
    case "contact":
      return { outcome: "join", person: "reuse" };
    case "nobody":
      return { outcome: "join", person: "new" };
    // Someone who has left rejoins through an admin; a non-staff login (a
    // portal user) is brought in with an invitation, which an admin sends.
    case "left":
    case "login":
    case null:
      return REFUSED;
  }
}

/** The domain of an address, lower-cased: what a link's allowed domains are matched against. */
export function emailDomain(email: string): string {
  const at = email.lastIndexOf("@");
  return at < 0 ? "" : email.slice(at + 1).trim().toLowerCase();
}

export function domainAllowed(email: string, allowedDomains: readonly string[]): boolean {
  const domain = emailDomain(email);
  return domain !== "" && allowedDomains.includes(domain);
}

/** The form's note above the fields. */
export const domainHint = (domains: readonly string[]) => `Only ${domainsOr(domains)} email addresses can join with this link.`;

export const JoinInput = z.object({
  fullName: z.string().trim().min(2, "Give your full name.").max(120, "Keep your name under 120 characters."),
  email: z.string().trim().toLowerCase().email("Give your work email.").max(254),
});
export type JoinInput = z.infer<typeof JoinInput>;

/**
 * Why a join step answered no. The page picks its card from this code, never by
 * comparing sentences, so rewording a message cannot move it to another card.
 *
 * - refused: the one refusal (JOIN_REFUSAL), for every reason
 * - on-team: already on the team (ALREADY_ON_TEAM), on Finish only
 * - invalid: a field will not do; the form says which
 * - failed: the email or the join could not be finished; try again
 */
export type JoinErrorCode = "refused" | "on-team" | "invalid" | "failed";
export type JoinFailure = { ok: false; error: string; code: JoinErrorCode };

/** The one refusal as a step's answer. */
export const JOIN_REFUSED: JoinFailure = { ok: false, error: JOIN_REFUSAL, code: "refused" };

/** Which card the page shows after a step answered with an error. */
export function screenFor(code: JoinErrorCode): "refused" | "member" | "form" {
  switch (code) {
    case "refused":
      return "refused";
    case "on-team":
      return "member";
    case "invalid":
    case "failed":
      return "form";
  }
}
