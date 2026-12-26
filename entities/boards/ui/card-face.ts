// The words on a card's face on the board, as the approved canvas reads them
// (W.160; https://claude.ai/artifact/EwRwp6V5VYUGgBuxxu5R6W, "Card faces on the
// board"). Pure, so the wording is pinned by tests without a DOM.

import { businessDate } from "@/kernel/config/dates";
import { cardPrUrl, prKey, type CardPrState } from "@/entities/boards/lib/types";
import { prPillLabel } from "./card-pills";
import { chipDate, shortDate } from "./card-chips";
import { isDone, isSetAside, isClosed, isOpen } from "@/entities/boards/lib/card-stage";

/** The one date on a card's meta line, and what kind of date it is. */
export type FaceDate = { text: string; kind: "due" | "overdue" | "waiting" | "done" | "not-doing" };

/**
 * A card that is closed, whether finished (`done`) or set aside
 * (`not_doing`). Both are history: the face mutes the title and drops the
 * priority, the size and the date edit, because none of them is a question
 * anybody still has to answer about the card (bug hunt F14).
 */
export function isClosedCard(card: { status: string }): boolean {
  return isClosed(card);
}

/**
 * "Sat 10 Oct" for a due date, "Overdue · 2 Oct" for a late one, "Done 3 Oct"
 * for finished work, "Not doing" for work set aside, or null when there is
 * nothing to say.
 *
 * Overdue is said in WORDS as well as in the error colour, because a colour
 * is never the only thing carrying a meaning, and the weekday goes once the
 * word is there: "Overdue · Thu 2 Oct" is a line too long for what it says.
 * A finished card dates its completion, not its old due date, which no longer
 * matters; the completion is a timestamp, read as the business day it fell on.
 *
 * A card set aside says what happened and no date (bug hunt F14). Its old due
 * date read as an ordinary date, often a past one, on work nobody owes. Not
 * Doing leaves completed_at empty on purpose (it means finished to every
 * report), and the card's latest column move is not proof of when it was set
 * aside — a parent's move closes its children without moving them — so a date
 * here would be a guess.
 */
export function faceDate(
  card: { status: string; due_date: string | null; completed_at: string | null; waiting?: boolean },
  overdue: boolean,
): FaceDate | null {
  if (isDone(card)) {
    return card.completed_at ? { text: `Done ${shortDate(businessDate(card.completed_at))}`, kind: "done" } : null;
  }
  if (isSetAside(card)) return { text: "Not doing", kind: "not-doing" };
  if (!card.due_date) return null;
  // Parked on someone else (W.207.4): the plain date, dimmed, never "Overdue".
  if (card.waiting) return { text: chipDate(card.due_date), kind: "waiting" };
  return overdue
    ? { text: `Overdue · ${shortDate(card.due_date)}`, kind: "overdue" }
    : { text: chipDate(card.due_date), kind: "due" };
}

/** "PR #1781 merged" once the state is known (W.161), "PR #1781" until then. */
export function facePrLabel(url: string, state: CardPrState | null): string {
  return state ? `${prPillLabel(url)} ${state}` : prPillLabel(url);
}

/**
 * The work a merged PR left open on its card (O2.163; prototype approved 6 Dec
 * 2026, https://claude.ai/artifact/8cqMD9qQx5G4PQakcMqxLG). The nightly PR
 * sync moves a card to Done when its PR merges only if nothing on it is still
 * open (pr-done.ts), because landing it would tick work the PR did not cover.
 * Such a card used to sit in Doing with a green "merged" chip and nothing to
 * say why, so it read as a card the sync had missed.
 *
 * Subtasks are counted as the face counts them, without the ones set aside,
 * which nobody owes. Null when the PR is not merged or nothing is open, so the
 * chip and the drawer say nothing more than before.
 *
 * Null too when the sync would not land the card once the work is closed, since
 * the chip and the drawer promise that it will. Both of pr-done.ts's routines
 * read only open, unarchived, top-level cards, and skip a card already landed
 * for its current PR (`metadata.pr_done`), which a person then moved back out
 * of Done: that person's answer stands. The same conditions are kept here.
 */
export type MergedOpenWork = {
  /** Open subtasks and open blockers together: the "· N open" on the chip. */
  open: number;
  /** "5 subtasks", "1 blocker", "2 subtasks and 1 blocker". */
  things: string;
  /** The same with "open" in it: "5 open subtasks". */
  openThings: string;
  /** "are" for more than one, "is" for one. */
  verb: "are" | "is";
  /** What closes them: a subtask is ticked, a blocker resolved. */
  closedBy: "ticked" | "resolved" | "closed";
};
export function mergedOpenWork(
  state: CardPrState | null,
  card: {
    status: string;
    archived_at: string | null;
    parent_task_id: string | null;
    metadata: Record<string, unknown>;
    subtasks: { done: boolean; setAside?: boolean }[];
    blockers: { resolved: boolean }[];
  },
): MergedOpenWork | null {
  if (state !== "merged") return null;
  if (!isOpen(card) || card.archived_at || card.parent_task_id) return null;
  if (card.metadata["pr_done"] === prKey(cardPrUrl(card))) return null;
  const subtasks = card.subtasks.filter((s) => !s.done && !s.setAside).length;
  const blockers = card.blockers.filter((b) => !b.resolved).length;
  const open = subtasks + blockers;
  if (open === 0) return null;
  const count = (n: number, noun: string, adj: string) => (n ? `${n} ${adj}${noun}${n === 1 ? "" : "s"}` : "");
  const both = (a: string, b: string) => [a, b].filter(Boolean).join(" and ");
  return {
    open,
    things: both(count(subtasks, "subtask", ""), count(blockers, "blocker", "")),
    openThings: both(count(subtasks, "subtask", "open "), count(blockers, "blocker", "open ")),
    verb: open === 1 ? "is" : "are",
    closedBy: blockers === 0 ? "ticked" : subtasks === 0 ? "resolved" : "closed",
  };
}

/**
 * The merged chip's tooltip when work is left (O2.163): "PR #2804 merged. 5
 * subtasks are still open, so the card moves to Done when they are ticked."
 */
export function mergedOpenTitle(url: string, work: MergedOpenWork): string {
  const they = work.open === 1 ? "it is" : "they are";
  return `${prPillLabel(url)} merged. ${work.things} ${work.verb} still open, so the card moves to Done when ${they} ${work.closedBy}.`;
}

/** "2 blockers", "1 blocker": the blocked chip's words. */
export function blockedLabel(open: number): string {
  return `${open} blocker${open === 1 ? "" : "s"}`;
}
