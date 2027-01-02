import { createHash } from "node:crypto";
import { MUST_SUBJECT } from "./kinds";
import type { MustDo } from "./must";
import { mustCardFacts } from "./must-card-words";
import { mustStep, type Phrasebook } from "./must-words";
import { metaOf } from "./pin-handover";

// Must dos as Workboard cards: the plan. Every live must do is one open card for its owner on the
// property board. After each complete sync the plan says which cards to open, which to close because
// the property system cleared the must do, and what to correct on the rest. Pure: data/must-cards.ts
// reads what it needs and data/must-cards-write.ts writes it.
//
// A card's subject is property:must and a uuid made from "<must do>@<stage>", since tasks.subject_id
// is a uuid column. The stage is in the key, so "first notice sent, second notice next" closes one
// card and opens the next. The key and the rule are in the card's metadata, in words.
//
// The property system is where a must do is cleared, so a person's move does not clear one:
// - Set aside in Not Doing while it is still open there: back to To do.
// - Left in Done while it is still open there: back to Waiting, as someone said they sent it.
// - Closed by the sync itself, and the must do is back: the same card comes back, never a second one
//   that nobody can link to the first.
// A card one person handed to another keeps its assignee until the property's manager changes.

/** Who a must do's card goes to: its owner's person here, or nobody, and why. */
export type MustAssignee = { personId: string | null; name: string | null; reason: string | null };

/** An open must-do card, as the board holds it. */
export type OpenMustCard = { id: string; subject_id: string | null; due_date: string | null; assignee_id: string | null; metadata: unknown };
/** A must do's card in Done or Not Doing. */
export type ClosedMustCard = { id: string; subject_id: string | null; status: string; assignee_id: string | null; completed_at: string | null; metadata: unknown };

export type CardColumn = "todo" | "waiting";
type CardOpen = { key: string; subjectId: string; must: MustDo; column: CardColumn; dueDate: string; assignee: MustAssignee };
export type CardClose = { cardId: string; key: string | null; reason: "cleared" | "next_stage" | "shadow"; metadata: Record<string, unknown> };
type CardKept = { cardId: string; key: string; must: MustDo };
/** `new_owner`: the property has another manager. `linked`: it had nobody, and its owner has a login here now. */
type CardReassign = CardKept & { to: MustAssignee; because: "new_owner" | "linked"; metadata: Record<string, unknown> };
type CardReopen = CardKept & { column: CardColumn };
/** `closedAt` is when the sync closed it, which the card's history then names. */
type CardBringBack = CardReopen & { dueDate: string; to: MustAssignee; closedAt: string; metadata: Record<string, unknown> };

export type MustCardPlan = {
  open: CardOpen[];
  close: CardClose[];
  redate: (CardKept & { from: string | null; to: string })[];
  leave: CardKept[];
  reassign: CardReassign[];
  /** Cards a person left in Done while the must do is still open. */
  reopen: CardReopen[];
  /** Cards a person set aside in Not Doing while the must do is still open. */
  sendBack: CardReopen[];
  /** Cards the sync closed, whose must do is back. */
  bringBack: CardBringBack[];
  /** Kept cards that gain a fact they lack. A card reassigned gets them in that write instead. */
  stamp: { cardId: string; key: string; metadata: Record<string, unknown> }[];
  /**
   * Every live must do once, in the order read. `assignee` is who its owner is today; `holder` is who
   * holds its card once the plan is written, which differs for a card one person handed to another.
   */
  live: { key: string; must: MustDo; assignee: MustAssignee; holder: MustAssignee }[];
  /** Must dos of a rule still being tried out: they make no card. */
  shadow: number;
};

/** The metadata key a close writes: the moment the sync closed the card, which the same write gives it as its completed_at. */
export const SYNC_CLOSED_AT = "sync_closed_at";

/** A must do's card key: the must do and its stage. */
export const mustCardKey = (m: Pick<MustDo, "id" | "stage">) => `${m.id}@${m.stage}`;

/**
 * The uuid a must do's card carries as its subject: the same on every run, and a new one for each
 * stage. Shaped as a version 5 uuid. Never change how it is made: every open card would stop matching
 * its must do.
 */
export function mustCardSubjectId(m: Pick<MustDo, "id" | "stage">): string {
  const h = createHash("sha1").update(`${MUST_SUBJECT}\u0000${mustCardKey(m)}`).digest("hex");
  const variant = ((parseInt(h[16], 16) & 0x3) | 0x8).toString(16);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-${variant}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/** The must do and stage a card was opened for, from its metadata. */
export function mustOfCard(metadata: unknown): Pick<MustDo, "id" | "stage"> | null {
  const { must_id: id, stage } = metaOf(metadata);
  return typeof id === "string" && typeof stage === "number" ? { id, stage } : null;
}

/**
 * The priority a card is born with. Arrears come first, as they do in every list here: a tenant days
 * late is the most pressing thing an agency has. Read once, at birth: a person may change it, and no
 * sync sets it back.
 */
export function mustCardPriority(m: Pick<MustDo, "rule" | "stage">): "p1" | "p2" {
  const step = mustStep(m);
  return step === "first_notice" || step === "second_notice" || step === "court" ? "p1" : "p2";
}

/** A pin's card: the Workboard's own default, so a pin never outranks a must do. */
export const PIN_PRIORITY = "p3";

const without = (meta: Record<string, unknown>, ...keys: string[]): Record<string, unknown> => Object.fromEntries(Object.entries(meta).filter(([k]) => !keys.includes(k)));

/**
 * A card's metadata with the facts it should carry, or null when it already does. The property and
 * why it is due are written once. Why it waits follows the must do: written while it is paused, gone
 * once the pause ends.
 */
export function stampedMeta(book: Phrasebook, meta: Record<string, unknown>, m: MustDo): Record<string, unknown> | null {
  const { paused, ...facts } = mustCardFacts(book, m);
  const missing = Object.entries(facts).filter(([k]) => typeof meta[k] !== "string" || meta[k] === "");
  const pauseMoved = paused !== undefined ? meta.paused !== paused : "paused" in meta;
  if (missing.length === 0 && !pauseMoved) return null;
  return { ...without(meta, "paused"), ...Object.fromEntries(missing), ...(paused !== undefined ? { paused } : {}) };
}

/** A card's metadata with the facts a new card would carry today, for one that comes back: its rule may have changed since it closed. */
function refreshedMeta(book: Phrasebook, meta: Record<string, unknown>, m: MustDo): Record<string, unknown> {
  return { ...without(meta, "unit_id", "paused", SYNC_CLOSED_AT), ...mustCardFacts(book, m), owner_member_id: m.ownerId };
}

/** Whether the property has another manager than the one the card was opened for. */
const ownerChanged = (meta: Record<string, unknown>, m: MustDo) => "owner_member_id" in meta && (meta.owner_member_id ?? null) !== m.ownerId;

/** Whether the sync itself closed this card, and nobody has closed it again since: a later move into Done rewrites completed_at. */
function closedBySync(c: ClosedMustCard): string | null {
  const mark = metaOf(c.metadata)[SYNC_CLOSED_AT];
  return typeof mark === "string" && c.completed_at !== null && Date.parse(mark) === Date.parse(c.completed_at) ? c.completed_at : null;
}

/** A card's holder, as a report line names them. */
export const whoOf = (a: MustAssignee) => (a.personId ? (a.name ?? "a login with no name") : `unassigned (${a.reason ?? "no login"})`);

export const emptyPlan = (): MustCardPlan => ({ open: [], close: [], redate: [], leave: [], reassign: [], reopen: [], sendBack: [], bringBack: [], stamp: [], live: [], shadow: 0 });

/**
 * The plan for one run, from every must do (live and tried out), the open must-do cards, and the
 * closed cards of live must dos that have none open, newest first. A paused must do's card sits in
 * Waiting when the board has that column; any other opens in To do.
 */
export function planMustCards(input: {
  book: Phrasebook;
  musts: readonly MustDo[];
  cards: readonly OpenMustCard[];
  closed: readonly ClosedMustCard[];
  assigneeOf: (m: MustDo) => MustAssignee;
  hasWaitingColumn: boolean;
}): MustCardPlan {
  const { book } = input;
  const plan = emptyPlan();
  const live = new Map<string, MustCardPlan["live"][number]>();
  const shadowSubjects = new Set<string>();
  const liveMustIds = new Set<string>();
  for (const m of input.musts) {
    const subjectId = mustCardSubjectId(m);
    if (m.shadow) {
      plan.shadow += 1;
      shadowSubjects.add(subjectId);
    } else if (!live.has(subjectId)) {
      const assignee = input.assigneeOf(m);
      const entry = { key: mustCardKey(m), must: m, assignee, holder: assignee };
      live.set(subjectId, entry);
      liveMustIds.add(m.id);
      plan.live.push(entry);
    }
  }
  // The names this run knows, for a card handed to someone: anyone who owns a must do here.
  const names = new Map(plan.live.flatMap(({ assignee }) => (assignee.personId && assignee.name ? [[assignee.personId, assignee.name] as const] : [])));
  /** Who holds a card that keeps its assignee. */
  const keptBy = (assigneeId: string | null, owner: MustAssignee): MustAssignee => {
    if (assigneeId === owner.personId) return owner;
    return assigneeId ? { personId: assigneeId, name: names.get(assigneeId) ?? null, reason: null } : { personId: null, name: null, reason: "its card has no assignee" };
  };
  const columnOf = (m: MustDo): CardColumn => (m.state === "paused" && input.hasWaitingColumn ? "waiting" : "todo");

  const carded = new Set<string>();
  for (const c of input.cards) {
    const hit = c.subject_id ? live.get(c.subject_id) : undefined;
    if (!c.subject_id || !hit) {
      const of = mustOfCard(c.metadata);
      const reason = c.subject_id && shadowSubjects.has(c.subject_id) ? "shadow" : of && liveMustIds.has(of.id) ? "next_stage" : "cleared";
      plan.close.push({ cardId: c.id, key: of && mustCardKey(of), reason, metadata: metaOf(c.metadata) });
      continue;
    }
    carded.add(c.subject_id);
    const { key, must } = hit;
    if (c.due_date !== must.triggerOn) plan.redate.push({ cardId: c.id, key, must, from: c.due_date, to: must.triggerOn });
    else plan.leave.push({ cardId: c.id, key, must });

    // Who it was opened for is in its metadata; handing the card on changes only the assignee.
    const meta = metaOf(c.metadata);
    const newOwner = ownerChanged(meta, must);
    const linked = !newOwner && !c.assignee_id && hit.assignee.personId !== null;
    const stamped = stampedMeta(book, meta, must);
    if (newOwner || linked) {
      plan.reassign.push({ cardId: c.id, key, must, to: hit.assignee, because: newOwner ? "new_owner" : "linked", metadata: { ...(stamped ?? meta), owner_member_id: must.ownerId } });
    } else {
      hit.holder = keptBy(c.assignee_id, hit.assignee);
      if (stamped) plan.stamp.push({ cardId: c.id, key, metadata: stamped });
    }
  }

  const newestClosed = new Map<string, ClosedMustCard>();
  for (const c of input.closed) if (c.subject_id && !newestClosed.has(c.subject_id)) newestClosed.set(c.subject_id, c);
  for (const [subjectId, entry] of live) {
    if (carded.has(subjectId)) continue;
    const { key, must, assignee } = entry;
    const shut = newestClosed.get(subjectId);
    if (!shut) {
      plan.open.push({ key, subjectId, must, column: columnOf(must), dueDate: must.triggerOn, assignee });
      continue;
    }
    const closedAt = shut.status === "done" ? closedBySync(shut) : null;
    if (closedAt) {
      // It opens where a new card would, since nobody said they sent anything.
      const meta = metaOf(shut.metadata);
      const to = ownerChanged(meta, must) || !shut.assignee_id ? assignee : keptBy(shut.assignee_id, assignee);
      plan.bringBack.push({ cardId: shut.id, key, must, column: columnOf(must), dueDate: must.triggerOn, to, closedAt, metadata: refreshedMeta(book, meta, must) });
      entry.holder = to;
      continue;
    }
    if (shut.status === "done") plan.reopen.push({ cardId: shut.id, key, must, column: input.hasWaitingColumn ? "waiting" : "todo" });
    else plan.sendBack.push({ cardId: shut.id, key, must, column: columnOf(must) });
    entry.holder = keptBy(shut.assignee_id, assignee);
  }
  plan.open.sort((a, b) => whoOf(a.assignee).localeCompare(whoOf(b.assignee)) || a.dueDate.localeCompare(b.dueDate) || a.key.localeCompare(b.key));
  return plan;
}
