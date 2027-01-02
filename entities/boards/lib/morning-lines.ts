// Late cards for the Operations morning list (the Lark notifications plan).
// Built here because boards owns tasks.
//
// "Late" is the board's rule, the one the Flow view, My Week and the card face
// already ask (isOverdue in card-facts.ts): a top-level card, open by its lane,
// past its date, not parked in Waiting and not snoozed. This list used to ask
// the database for anything past due with no completion date. That counted
// Not Doing cards, which are set aside and so never get a completion date,
// every subtask, and cards parked in Waiting. On 2 Dec 2026 it said 115 cards
// were past due while the board it links to said 24 (O2.166).

import { companyOs } from "@/kernel/data/supabase";
import { mustPagesIn } from "@/kernel/data/read";
import { byOwner, firstNames, plural, rows, type ListLine } from "@/kernel/messaging/office-list";
import { OPEN_STATUS, isOpen, type ColumnFlags } from "./card-stage";
import { isInProgressLane, isWaitingLane } from "./board-state";
import { weeklySprintChat } from "./sprint-cadence";
import { BOARD_SELECT, isSnoozed, type BoardRow } from "./types";
import { isOverdue } from "./card-facts";

/** A top-level card as the morning list reads it. */
export type LateCandidate = {
  assignee_id: string | null;
  status: string;
  due_date: string | null;
  board_column_id: string | null;
  metadata: Record<string, unknown> | null;
};

/** A board lane, by the flags that decide a card's stage and whether it is parked. */
export type LateLane = ColumnFlags & { id: string; name: string };

/** The cards the board calls late on `today` (a Saigon business date), from top-level cards and their lanes. */
export function lateOnTheBoard<C extends LateCandidate>(cards: C[], lanes: LateLane[], today: string): C[] {
  const laneById = new Map(lanes.map((l) => [l.id, l]));
  return cards.filter((c) => {
    const lane = c.board_column_id ? laneById.get(c.board_column_id) : undefined;
    // The stored status is the stage: since ADR 0037 the database sets it from
    // the card's column on every write, so it cannot disagree with the lane.
    // The lane is still read here for one thing only, whether it is Waiting.
    const card = { status: c.status, due_date: c.due_date, waiting: lane ? isWaitingLane(lane.name) : false };
    return isOverdue(card, today) && !isSnoozed({ metadata: c.metadata ?? {} }, today);
  });
}

export async function overdueCardMorningLines(today: string): Promise<ListLine[]> {
  // Only open rows can be late: a lane can close an open card, never reopen a closed one.
  const candidates = (await rows(
    "cards",
    companyOs
      .from("tasks")
      .select("assignee_id, status, due_date, board_column_id, metadata")
      .is("archived_at", null)
      .is("parent_task_id", null)
      .eq("status", OPEN_STATUS)
      .lt("due_date", today)
      .limit(5000),
  )) as unknown as LateCandidate[];
  if (candidates.length === 0) return [];
  const laneIds = [...new Set(candidates.map((c) => c.board_column_id).filter((id): id is string => id !== null))];
  const lanes = await mustPagesIn<LateLane>(laneIds, "[morning-lists] lanes", (slice, from, to) =>
    companyOs.from("board_columns").select("id, name, is_done, is_not_doing").in("id", slice).order("id").range(from, to),
  );
  const cards = lateOnTheBoard(candidates, lanes, today);
  if (cards.length === 0) return [];
  const names = await firstNames(cards.map((c) => c.assignee_id));
  const counts = [...byOwner(cards, (c) => c.assignee_id, names)].map(([who, g]) => ({ who, n: g.length })).sort((a, b) => b.n - a.n);
  const top = counts.slice(0, 4).map((c) => `${c.who} ${c.n}`).join(", ");
  const rest = counts.length > 4 ? `, and ${counts.length - 4} more people` : "";
  return [{ who: null, text: `${plural(cards.length, "card")} past due: ${top}${rest}. Each owner re-dates or closes theirs.`, href: "/admin/edges/workboard" }];
}

// The Revenue morning list's Workboard section (Dave, 2026-12-04): what each
// person on the boards that report to the Revenue chat is doing, what falls
// due today and what is late, so the chat sees each day's plan and not only
// what closed. A person with open cards and nothing in Doing is named too:
// that is the board going quiet, which the closed-cards post cannot show.

/** A top-level card as the Revenue Workboard section reads it. */
export type RevenueCard = LateCandidate & { title: string; board_id: string };

/** At most this many titles in one line; the rest read as "and N more". */
const TITLE_CAP = 3;

function titles(cards: { title: string }[]): string {
  const shown = cards.slice(0, TITLE_CAP).map((c) => c.title.trim());
  const more = cards.length - shown.length;
  return `${shown.join("; ")}${more > 0 ? `; and ${more} more` : ""}`;
}

/**
 * One line per person, in name order: the cards in Doing by title (or "nothing
 * in Doing" when they hold open cards), then how many are due today and how
 * many are late by the board's own rule. Only Doing is named, so a card that is
 * both in Doing and due is not listed twice.
 * Unassigned cards are left out: the line names who acts.
 */
export function revenueBoardLines(cards: RevenueCard[], lanes: LateLane[], today: string, names: Map<string, string>, hrefOf: (boardId: string) => string): ListLine[] {
  const laneById = new Map(lanes.map((l) => [l.id, l]));
  const open = cards.filter((c) => isOpen(c) && c.assignee_id);
  const late = new Set(lateOnTheBoard(open, lanes, today));
  const people = [...new Set(open.map((c) => c.assignee_id as string))]
    .map((id) => ({ id, who: names.get(id) ?? "No owner" }))
    .sort((a, b) => a.who.localeCompare(b.who));
  const lines: ListLine[] = [];
  for (const { id, who } of people) {
    const mine = open.filter((c) => c.assignee_id === id);
    const href = hrefOf(mine[0].board_id);
    const doing = mine.filter((c) => {
      const lane = c.board_column_id ? laneById.get(c.board_column_id) : undefined;
      return lane ? isInProgressLane(lane.name) : false;
    });
    const dueToday = mine.filter((c) => c.due_date?.slice(0, 10) === today);
    const overdue = mine.filter((c) => late.has(c));
    const counts = [dueToday.length > 0 ? `${dueToday.length} due today` : "", overdue.length > 0 ? `${overdue.length} overdue` : ""].filter(Boolean).join(", ");
    const now = doing.length > 0 ? `Doing: ${titles(doing)}.` : `Nothing in Doing (${plural(mine.length, "open card")}).`;
    lines.push({ who, text: counts ? `${now} ${counts}.` : now, href });
  }
  return lines;
}

/** The Workboard section of the Revenue morning list, read from the boards whose weekly sprints report to the Revenue chat. */
export async function revenueBoardMorningLines(today: string): Promise<ListLine[]> {
  const boards = ((await rows("boards", companyOs.from("boards").select(BOARD_SELECT).eq("status", "active").is("archived_at", null))) as unknown as BoardRow[]).filter(
    (b) => weeklySprintChat(b) === "revenue",
  );
  if (boards.length === 0) return [];
  const boardIds = boards.map((b) => b.id);
  const cards = await mustPagesIn<RevenueCard>(boardIds, "[morning-lists] revenue cards", (slice, from, to) =>
    companyOs
      .from("tasks")
      .select("id, title, board_id, assignee_id, status, due_date, board_column_id, metadata")
      .in("board_id", slice)
      .is("archived_at", null)
      .is("parent_task_id", null)
      .eq("status", OPEN_STATUS)
      .order("id")
      .range(from, to),
  );
  if (cards.length === 0) return [];
  const lanes = await mustPagesIn<LateLane>(boardIds, "[morning-lists] revenue lanes", (slice, from, to) =>
    companyOs.from("board_columns").select("id, name, is_done, is_not_doing").in("board_id", slice).order("id").range(from, to),
  );
  const names = await firstNames(cards.map((c) => c.assignee_id));
  const slugOf = new Map(boards.map((b) => [b.id, b.slug]));
  return revenueBoardLines(cards, lanes, today, names, (id) => `/team/boards/${slugOf.get(id) ?? ""}`);
}
