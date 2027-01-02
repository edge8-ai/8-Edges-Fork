// The notification router (Z.7, Automation Plan B1/D): the one way a routine
// sends a Lark notice. A caller names a kind from the registry below, who it
// is for, the message and a dedupe key; the router decides when it goes:
//
// - an urgent notice (every ops alert) goes now, whatever the hour;
// - an immediate kind goes now in working hours, and in quiet hours (outside
//   weekday 09:00 to 18:00 Saigon time) it is held in
//   company_os.notification_queue until the next working morning;
// - a digest kind is queued for its recipient's one message on the next
//   working morning (notification-flush.ts sends both).
//
// Every send claims the dedupe key in the effect ledger first (kernel/audit
// once()), so a retried step, a second Run-now or a repeated call never sends
// twice, and a run in shadow mode records what it would have sent instead of
// sending or queuing anything (Z.17).
//
// A failed send is a failure the caller turns into a failed step (failureOf),
// because a Lark rejection arrives as HTTP 200 with a non-zero code and a
// sender that only awaited the fetch reported it as delivered (2026-09-11). An
// unset webhook is a failure too. A declined send, to a person who opted out
// of Lark DMs, is not: they asked not to receive it.
//
// The in-app inbox (company_os.notifications) is a page a person chooses to
// open and is never pushed from here.
import { once } from "@/kernel/audit/effects";
import { currentRunMode } from "@/kernel/audit/run-context";
import type { RoutineFailure } from "@/kernel/audit/routine-result";
import { companyOs } from "@/kernel/data/supabase";
import type { Json } from "@/kernel/data/supabase/database.types";
import { personIdForEmail } from "@/kernel/identity/person-by-email";
import { inQuietHours, nextWorkingMorning } from "./business-hours";
import { LARK_CHATS, postToChat, type LarkChat, type LarkMessage, type SendOutcome } from "./lark";
import { deliverLarkDm } from "./lark-api";
import { alertSystem } from "./system-alert";
import type { MessageCategory } from "./message-category";
import { redactSignInLinks } from "./sign-in-links";

export type Urgency = "normal" | "urgent";
type KindSpec = {
  delivery: "immediate" | "digest";
  urgency: Urgency;
  about: string;
  /** True for a kept office-chat post (the morning lists, the weekly reports); any other chat post is held (kernel/messaging/lark.ts). */
  officePost?: true;
  /** False keeps a direct message to a person off the CRM timeline (company_os.interactions), for a notice private to them. Unset logs it, as every other DM is. */
  crmLog?: false;
};

/**
 * Every kind of notice the router sends, and whether it goes at once or in the
 * morning digest. Org-level configuration: there is no per-person setting,
 * which would be a design change for the owner to approve first. A kind's urgency
 * is its default; a caller may raise one notice to urgent.
 */
export const NOTICE_KINDS = {
  // English Program PR 9: the weekly recap is drafted and waits for the
  // organiser's edit or send; one Lark line to them, beside the Inbox line.
  "training.weekly-recap": {
    delivery: "immediate",
    urgency: "normal",
    about: "A training plan's weekly recap is drafted and waits for its organiser to add, edit, send or hold it before the Monday deadline.",
  },
  // AK.5: the one Lark message an ask sends each person it is made of, and the
  // one private reminder the working day before it is due. Never urgent:
  // nothing about an ask is broken right now, so one made after 18:00 or at the
  // weekend waits for 09:00 on the next weekday. Neither leaves a row on the
  // CRM timeline, which is a client's contact history: the reminder is private
  // to its person (ADR 0020), and a staff notice has no place there.
  //
  // Keep this kind immediate. Outside working hours the reminder is not sent
  // at all (AK.10): quest-messages.ts sendDueSoon checks the hour itself and
  // hands notify the same instant, so the plan here is always send and the
  // reminder never reaches notification_queue. As a digest or held kind it
  // would be queued under the person's address, a stored record of who is
  // still out on an ask.
  "quests.ask": {
    delivery: "immediate",
    urgency: "normal",
    about: "An ask was made of the person, or they have not yet answered one due tomorrow: one Lark message that links to the Asks page.",
    crmLog: false,
  },
  // Equipment purchases (Dave, 2026-11-28): an approval tells the requester and
  // the accountant who buys it, and the approver hears on Monday about any
  // request that stalled on the way to delivered with its red invoice.
  "org.equipment-approved": {
    delivery: "immediate",
    urgency: "normal",
    about: "An equipment request was approved: the requester hears to order it with the accountant, and the accountant hears what to buy and how to pay for it.",
  },
  "org.equipment-stalled": {
    delivery: "immediate",
    urgency: "normal",
    about: "Monday's list for the equipment approver of requests waiting too long to be decided, ordered, delivered or given their red invoice. Nothing is sent when nothing is stalled.",
  },
  "ops.alert": {
    delivery: "immediate",
    urgency: "urgent",
    about: "Something broke or is about to and a person must act: a failed sync, a token near expiry, broken invariants. Never held.",
  },
  "ops.digest": {
    delivery: "digest",
    urgency: "normal",
    about: "Operations news that can wait for the morning, such as the key results an overnight sync moved.",
  },
  "revenue.weekly-pulse": {
    delivery: "immediate",
    urgency: "normal",
    about: "The old weekly marketing pulse. Held since the Lark notifications plan: Wednesday's Revenue morning list carries the marketing report now.",
  },
  // The one message an office chat gets each working day (the Lark
  // notifications plan, 2026-11-18): every line names a person and an action.
  // Tuesday: the one person who imports the LinkedIn export hears when last
  // week is missing, so Wednesday's marketing report has the figures.
  "revenue.linkedin-import": {
    delivery: "immediate",
    urgency: "normal",
    about: "A direct message to the LinkedIn importer on Tuesday when last week's export is not imported yet.",
  },
  "office.morning-list": {
    delivery: "immediate",
    urgency: "normal",
    about: "An office's 08:30 morning list: what each named person needs to do today. Nothing is sent on an empty day.",
    officePost: true,
  },
  // Z.7.1: three Revenue chat posts that fired outside working hours (the
  // closed cards at 18:00 every day, the digest and the blog notice at the
  // weekend too) now wait for the next working window like the pulse.
  "revenue.closed-cards": {
    delivery: "immediate",
    urgency: "normal",
    about: "The Revenue chat's end-of-day list of cards closed on the boards that report to it.",
  },
  "revenue.marketing-digest": {
    delivery: "immediate",
    urgency: "normal",
    about: "The Revenue chat's daily reminder of blog, LinkedIn and Facebook posts due to go out by hand.",
  },
  // A client pressed "Create your contract" on their proposal page: the deal's
  // owner hears at once, day or night, because a waiting client is the point.
  "revenue.proposal-accepted": {
    delivery: "immediate",
    urgency: "urgent",
    about: "A client accepted their proposal on its page; the deal moved to Contract Sent and the agreement waits for its owner's signature.",
  },
  "revenue.blog-published": {
    delivery: "immediate",
    urgency: "normal",
    about: "The Revenue chat's notice of scheduled blog posts published, of any not live yet, and of any that could not be published.",
  },
  "revenue.blog-put-back": {
    delivery: "immediate",
    urgency: "normal",
    about: "The Revenue chat's notice of published blog posts put back to their earlier status because their live URL never answered (R3.352).",
  },
  // Z.20: the team-facing messages the five-minute drivers and the boards send
  // when something happens elsewhere (a meeting summary lands, an approver
  // clicks, someone assigns a card). They went at whatever hour that was; now
  // they wait for the working window like every other notice to the team.
  // Messages to clients and other outside recipients do not come through here.
  "boards.card-assigned": {
    delivery: "immediate",
    urgency: "normal",
    about: "A card on a board was assigned to the person, by a teammate or filed from a client meeting.",
  },
  "crm.followup-approval": {
    delivery: "immediate",
    urgency: "normal",
    about: "The follow-up to a client meeting is drafted and waits on the meeting owner's approval.",
  },
  "crm.proposal-approval": {
    delivery: "immediate",
    urgency: "normal",
    about: "A proposal drafted from a sales call waits on a Revenue approver.",
  },
  "crm.proposal-live": {
    delivery: "immediate",
    urgency: "normal",
    about: "The proposal from the sales call a person uploaded is live in the client's portal.",
  },
  "crm.inquiry-filed": {
    delivery: "immediate",
    urgency: "normal",
    about: "The Operations chat's line for each contact-form inquiry the chain filed.",
  },
  "campaigns.agent-run": {
    delivery: "immediate",
    urgency: "normal",
    about: "The Revenue chat's notices from the writer and letter agents: ready for approval, published, sent, or stopped.",
  },
  // O1.173: approved leave cancelled by the person who booked it. Private to the
  // approver, so it stays off the CRM timeline like the asks above.
  "time-off.cancelled": {
    delivery: "immediate",
    urgency: "normal",
    about: "Somebody cancelled their own approved time off: one Lark message to whoever approves their leave, with the name and the dates only.",
    crmLog: false,
  },
  "client-programs.status-settled": {
    delivery: "immediate",
    urgency: "normal",
    about: "The Operations chat's note that a week's client status reports settled with some stopped.",
  },
} as const satisfies Record<string, KindSpec>;

export type NoticeKind = keyof typeof NOTICE_KINDS;

/** A person by their email address, or one of the group chats. */
export type NoticeTo = { person: string } | { chat: LarkChat };

export type NotifyInput = {
  kind: NoticeKind;
  to: NoticeTo;
  message: LarkMessage;
  /** One line the digest lists and the shadow record names; defaults to the text's first line or the card's title. */
  subject?: string;
  /** "<entity>:<notice>:<subject>[:<period>]", ids only: the effect ledger key, and the queue's. */
  dedupeKey: string;
  urgency?: Urgency;
  category?: MessageCategory;
};

export type NotifyResult =
  | { status: "sent" }
  | { status: "held"; until: string }
  | { status: "queued"; until: string }
  | { status: "duplicate"; reason: string }
  | { status: "shadow"; reason: string }
  | { status: "declined"; reason: string }
  | { status: "failed"; error: string };

/**
 * The failure a routine step reports for a notice that did not go, or none.
 * Held, queued, duplicate, shadow and declined notices are not failures.
 */
export function failureOf(result: NotifyResult, subject: string, step: string): RoutineFailure[] {
  return result.status === "failed" ? [{ subject, step, error: result.error }] : [];
}

/** Send, hold or queue one notice (see the top of this file). `now` is for the tests. */
export async function notify(input: NotifyInput, now: Date = new Date()): Promise<NotifyResult> {
  const spec: KindSpec | undefined = NOTICE_KINDS[input.kind];
  if (!spec) return { status: "failed", error: `unknown notice kind ${String(input.kind)}` };
  if (!input.dedupeKey.trim() || input.dedupeKey.startsWith("shadow:")) {
    return { status: "failed", error: `notice ${input.kind}: a dedupe key is required and may not start with shadow:` };
  }
  const urgency = input.urgency ?? spec.urgency;
  const plan = urgency === "urgent" ? "send" : spec.delivery === "digest" ? "digest" : inQuietHours(now) ? "held" : "send";
  if (currentRunMode() === "shadow") return recordInShadow(input, plan, now);
  if (plan !== "send") {
    const queued = await enqueue(input, plan, urgency, nextWorkingMorning(now));
    if (queued) return queued;
  }
  return sendNow(input);
}

/** Where a notice goes, by channel. The flush sends queued rows through this too. */
export function deliverNotice(to: NoticeTo, message: LarkMessage, category?: MessageCategory, kind?: string): Promise<SendOutcome> {
  // The queue stores a kind as text, so a row held before a kind existed still delivers.
  const spec = kind ? (NOTICE_KINDS as Record<string, KindSpec | undefined>)[kind] : undefined;
  if ("chat" in to) {
    // Broken goes to the system watchers, never an office chat.
    if (kind === "ops.alert") return alertSystem(message);
    return postToChat(to.chat, message, { ...(category ? { category } : {}), ...(spec?.officePost ? { keep: true as const } : {}) });
  }
  return deliverLarkDm(to.person, message, { category, ...(spec?.crmLog === false ? { crmLog: false } : {}) });
}

/**
 * Who a notice is for, in words a shadow record may carry: a chat by name, a
 * person never by address, because a shadow summary is read on Settings ->
 * Agents and must hold no personal data.
 */
export function describeTo(to: NoticeTo): string {
  return "chat" in to ? `the ${to.chat} chat` : "a person (Lark DM)";
}

/** The one line a notice is listed by: the caller's subject, the text's first line, or the card's title. */
export function subjectOf(message: LarkMessage, subject?: string): string {
  if (subject?.trim()) return subject.trim().slice(0, 160);
  if (typeof message === "string") return message.split("\n")[0].trim().slice(0, 160) || "Notice";
  const title = (message.card.header as { title?: { content?: unknown } } | undefined)?.title?.content;
  return typeof title === "string" && title.trim() ? title.trim().slice(0, 160) : "Lark card";
}

async function recordInShadow(input: NotifyInput, plan: "send" | "held" | "digest", now: Date): Promise<NotifyResult> {
  const when =
    plan === "send" ? "sent now" : plan === "held" ? `held until ${nextWorkingMorning(now).toISOString()}` : "queued for the morning digest";
  // In shadow once() never calls the act; it records the summary instead.
  const r = await once(input.dedupeKey, "lark", async () => ({ ok: false, error: "a shadow run never sends" }), {
    summary: `Lark ${input.kind} notice to ${describeTo(input.to)}, ${when}: ${subjectOf(input.message, input.subject)}`,
    detail: { kind: input.kind, plan },
  });
  return { status: "shadow", reason: r.acted ? "recorded" : r.reason };
}

/**
 * Queue a held or digest notice. Null means it could not be queued and is to
 * be sent now instead: a notice that arrives at night is better than one that
 * never arrives, which is the same choice once() makes when its ledger is down.
 * A message carrying a sign-in link is never queued either, because a queued
 * body is stored and that link is a credential until it is used.
 */
async function enqueue(input: NotifyInput, reason: "held" | "digest", urgency: Urgency, until: Date): Promise<NotifyResult | null> {
  const body = typeof input.message === "string" ? input.message : JSON.stringify(input.message.card);
  if (redactSignInLinks(body) !== body) {
    console.warn(`[router] ${input.dedupeKey}: carries a sign-in link, so it is sent now rather than queued`);
    return null;
  }
  let personId: string | null = null;
  if ("person" in input.to) {
    // The person is only the join to the timeline; a failed lookup loses that and nothing else.
    personId = await personIdForEmail(input.to.person).catch((err: unknown) => {
      console.error(`[router] ${input.dedupeKey}: person lookup failed:`, err instanceof Error ? err.message : err);
      return null;
    });
  }
  const message: Json = typeof input.message === "string" ? { text: input.message } : { card: input.message.card as Json };
  const { data, error } = await companyOs
    .from("notification_queue")
    .upsert(
      {
        kind: input.kind,
        channel: "chat" in input.to ? "lark_chat" : "lark_dm",
        recipient: "chat" in input.to ? input.to.chat : input.to.person.trim().toLowerCase(),
        person_id: personId,
        subject: subjectOf(input.message, input.subject),
        message,
        urgency,
        reason,
        dedupe_key: input.dedupeKey,
        deliver_after: until.toISOString(),
      },
      { onConflict: "dedupe_key", ignoreDuplicates: true },
    )
    .select("id");
  if (error) {
    console.error(`[router] ${input.dedupeKey}: the queue could not be written, sending now: ${error.message}`);
    return null;
  }
  if (!data || data.length === 0) return { status: "duplicate", reason: `${input.dedupeKey} is already queued` };
  return reason === "held" ? { status: "held", until: until.toISOString() } : { status: "queued", until: until.toISOString() };
}

async function sendNow(input: NotifyInput): Promise<NotifyResult> {
  // A holder rather than a let, because the act runs inside once() and its
  // assignment is invisible to the narrowing after the await.
  const seen: { declined: string | null } = { declined: null };
  const r = await once(
    input.dedupeKey,
    "lark",
    async () => {
      const out = await deliverNotice(input.to, input.message, input.category, input.kind);
      if (out.ok) return { ok: true };
      // A declined send releases the key like a failure, so a later notice
      // under the key can still go if the person opts back in; only the
      // caller's verdict differs.
      if (out.declined) seen.declined = out.reason;
      return { ok: false, error: out.reason };
    },
    { summary: `Lark ${input.kind} notice to ${describeTo(input.to)}: ${subjectOf(input.message, input.subject)}`, detail: { kind: input.kind } },
  );
  if (!r.acted) return r.shadow ? { status: "shadow", reason: r.reason } : { status: "duplicate", reason: r.reason };
  if (r.outcome.ok) return { status: "sent" };
  if (seen.declined) return { status: "declined", reason: seen.declined };
  return { status: "failed", error: r.outcome.error };
}

/** Whether a queued row names a chat the router knows. */
export function isLarkChat(name: string): name is LarkChat {
  return name in LARK_CHATS;
}
