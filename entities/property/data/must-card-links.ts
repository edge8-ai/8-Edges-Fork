import { liveCardsOfSubjectsOnBoard } from "@/entities/boards";
import { MUST_SUBJECT } from "../lib/kinds";
import type { MustDo } from "../lib/must";
import { mustCardSubjectId } from "../lib/must-cards";
import { wasPinnedOf, type WasPinned } from "../lib/pin-handover";
import { cardBoard, type CardBoard } from "./card-board";

// The cards behind the must dos on screen, so each row can say where its card sits and open it. One
// read for every row, by the subject each card carries.

/** Where a must do's card sits: To do and Doing are both open. `wasPinned` is the pin the card took over, if it took one. */
export type MustCardLink = { cardId: string; state: "open" | "waiting" | "done"; wasPinned?: WasPinned };

type Card = Awaited<ReturnType<typeof liveCardsOfSubjectsOnBoard>>[number];

/**
 * Where a card sits and which of a must do's cards it is: an open one before one in Not Doing, and
 * that before one in Done, with the one closed last first. The column wins over the stored status, as
 * on the board. One in Not Doing reads as open: its must do is, and the next sync sends it back.
 */
function placeOfCard(c: Card, board: CardBoard): { state: MustCardLink["state"]; rank: string } {
  if (c.status === "done" || c.board_column_id === board.doneColumnId) return { state: "done", rank: `0 ${c.completed_at ?? ""}` };
  if (c.status !== "open") return { state: "open", rank: "1" };
  return { state: c.board_column_id === board.waitingColumnId ? "waiting" : "open", rank: "2" };
}

/** Each must do's card, by must do id. A rule still being tried out makes no card, so its rows ask for none. */
export async function readMustCardLinks(musts: readonly Pick<MustDo, "id" | "stage" | "shadow">[]): Promise<Map<string, MustCardLink>> {
  const mustOf = new Map(musts.flatMap((m) => (m.shadow ? [] : [[mustCardSubjectId(m), m.id] as const])));
  const board = mustOf.size > 0 ? await cardBoard() : null;
  if (!board) return new Map();
  const best = new Map<string, { link: MustCardLink; rank: string }>();
  for (const c of await liveCardsOfSubjectsOnBoard(board.id, MUST_SUBJECT, [...mustOf.keys()])) {
    const mustId = c.subject_id && mustOf.get(c.subject_id);
    if (!mustId) continue;
    const { state, rank } = placeOfCard(c, board);
    const had = best.get(mustId);
    if (had && had.rank >= rank) continue;
    const wasPinned = wasPinnedOf(c.metadata);
    best.set(mustId, { link: { cardId: c.id, state, ...(wasPinned ? { wasPinned } : {}) }, rank });
  }
  return new Map([...best].map(([mustId, { link }]) => [mustId, link]));
}
