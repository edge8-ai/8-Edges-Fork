import { shortDay, zonedClock } from "@/kernel/config/dates";
import { whoOf, type CardClose, type CardColumn, type MustCardPlan } from "./must-cards";
import { mustCardTitle } from "./must-card-words";
import type { Phrasebook } from "./must-words";

// What the must-do step reports in the sync's run: the plan's counts, each person's cards and the
// plan's first 100 lines. In report mode this is all it does, so an agency can read what would happen
// before any card is written. Pure.

/** `report` works out the plan and writes nothing; `write` writes it. */
export type MustCardsMode = "report" | "write";

const REPORT_LINES = 100;

type PersonCards = { name: string; person_id: string | null; cards: number; due: number; to_open: number };

export type MustCardsReport = {
  mode: MustCardsMode;
  open: number;
  close: number;
  redate: number;
  leave: number;
  shadow: number;
  reassign: number;
  reopen: number;
  send_back: number;
  brought_back: number;
  /** Each person's cards once the plan is written, how many of those are due today, and how many it opens. */
  per_assignee: PersonCards[];
  unassigned: { must: string; reason: string }[];
  /** The plan's first lines, and how many more there are. */
  lines: string[];
  lines_more?: number;
  /** Write mode only: what was written, and the pins closed because their item has a must-do card now. */
  written?: { opened: number; closed: number; redated: number; reassigned: number; reopened: number; sent_back: number; brought_back: number; stamped: number };
  pins_closed?: number;
};

const columnWords = (column: CardColumn) => (column === "waiting" ? "Waiting" : "To do");

export function reportOf(mode: MustCardsMode, plan: MustCardPlan, { book, zone }: { book: Phrasebook; zone: string }): MustCardsReport {
  const closeWords: Record<CardClose["reason"], string> = {
    cleared: `${book.system} cleared it`,
    next_stage: "its next step gets a card of its own",
    shadow: "its rule is being tried out again",
  };
  const opening = new Set(plan.open.map((o) => o.key));
  const per = new Map<string | null, PersonCards>();
  const unassigned: MustCardsReport["unassigned"] = [];
  for (const { key, must, holder } of plan.live) {
    const slot = per.get(holder.personId) ?? { name: holder.personId ? (holder.name ?? "No name") : "Unassigned", person_id: holder.personId, cards: 0, due: 0, to_open: 0 };
    slot.cards += 1;
    if (must.state === "due") slot.due += 1;
    if (opening.has(key)) slot.to_open += 1;
    per.set(holder.personId, slot);
    if (!holder.personId && unassigned.length < REPORT_LINES) unassigned.push({ must: key, reason: holder.reason ?? "no login" });
  }
  const lines = [
    ...plan.open.map((o) => `open · ${whoOf(o.assignee)} · ${mustCardTitle(book, o.must)} · due ${o.dueDate} · ${columnWords(o.column)}`),
    ...plan.close.map((c) => `close · ${c.key ?? `card ${c.cardId}`} · ${closeWords[c.reason]}`),
    ...plan.redate.map((r) => `redate · ${r.key} · ${r.from ?? "no date"} to ${r.to}`),
    ...plan.reassign.map((r) => `reassign · ${r.key} · to ${whoOf(r.to)}, ${r.because === "linked" ? "now that its owner has a login here" : `its owner in ${book.system} now`}`),
    ...plan.reopen.map((r) => `reopen · ${r.key} · its card is in Done while ${book.system} still has it open: back to ${columnWords(r.column)}`),
    ...plan.sendBack.map((s) => `send back · ${s.key} · ${mustCardTitle(book, s.must)} · its card is in Not Doing while ${book.system} still has it open: back to ${columnWords(s.column)}`),
    ...plan.bringBack.map(
      (b) => `bring back · ${b.key} · ${mustCardTitle(book, b.must)} · its card closed on ${shortDay(zonedClock(b.closedAt, zone).date)} and it is due again: the same card back to ${columnWords(b.column)}, due ${b.dueDate}`,
    ),
  ];
  return {
    mode,
    open: plan.open.length,
    close: plan.close.length,
    redate: plan.redate.length,
    leave: plan.leave.length,
    shadow: plan.shadow,
    reassign: plan.reassign.length,
    reopen: plan.reopen.length,
    send_back: plan.sendBack.length,
    brought_back: plan.bringBack.length,
    per_assignee: [...per.values()].sort((a, b) => b.cards - a.cards || a.name.localeCompare(b.name)),
    unassigned,
    lines: lines.slice(0, REPORT_LINES),
    ...(lines.length > REPORT_LINES ? { lines_more: lines.length - REPORT_LINES } : {}),
  };
}
