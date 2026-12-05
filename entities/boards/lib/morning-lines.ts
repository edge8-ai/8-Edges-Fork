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
import { isSnoozed } from "./types";
import { OPEN_STATUS, type ColumnFlags } from "./card-stage";
import { isWaitingLane } from "./board-state";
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
