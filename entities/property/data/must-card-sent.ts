import { landCardAsSystem, linkedCard, openCardOfSubject } from "@/entities/boards";
import type { EventPayload } from "@/kernel/events";
import { source } from "../adapters";
import { MUST_SUBJECT } from "../lib/kinds";
import type { MustDo } from "../lib/must";
import { mustCardSubjectId, mustOfCard } from "../lib/must-cards";
import { CARD_LABEL, cardBoard, columnIdOf, type CardBoard } from "./card-board";
import { readMustDoAt } from "./must";
import { recheckMustCard, type Recheck } from "./must-recheck";

// Moving a must do's card to Done says "I've sent it". The property system is asked at once. If it
// agrees, the card stays in Done; if not yet, the card waits in Waiting and the sync closes it once
// the system clears the must do. The boards module announces the move and knows nothing of property.
//
// Marking it sent on the list moves the card the same way (settleMustCard). In report mode no must-do
// card exists, so both find none and do nothing. Nothing here writes to the property system.

const waitForSystem = (board: CardBoard, cardId: string) =>
  landCardAsSystem({ taskId: cardId, toColumnId: columnIdOf(board, "waiting"), label: CARD_LABEL, note: `Sent here, waiting for ${source.name}` });

/**
 * board.card.completed, for property. Does nothing once the must do is gone at the card's stage: the
 * system cleared it, which is also true of every card the sync itself closes. Raises when a card that
 * must leave Done cannot be moved, so the bus logs and audits it.
 */
export async function onMustCardCompleted(e: EventPayload<"board.card.completed">): Promise<void> {
  if (e.subjectType !== MUST_SUBJECT) return;
  const card = await linkedCard(e.taskId);
  if (card?.status !== "done") return;
  const key = mustOfCard(card.metadata);
  if (!key || mustCardSubjectId(key) !== card.subject_id) return;
  const m = await readMustDoAt(key.id, key.stage);
  if (!m || m.shadow || (await recheckMustCard(m)) === "confirmed") return;

  const board = await cardBoard();
  const stuck = `must-do card ${card.id} is in Done while its must do is open`;
  if (!board || board.id !== card.board_id) throw new Error(`${stuck}, and is not on the property board`);
  const moved = await waitForSystem(board, card.id);
  if (!moved.ok) throw new Error(`${stuck}: ${moved.error}`);
}

/** Marking a must do sent on the list moves its open card: to Done when the system agrees, to Waiting when not. Never throws, so the page's answer is the check's. */
export async function settleMustCard(m: Pick<MustDo, "id" | "stage">, answer: Recheck): Promise<void> {
  try {
    const board = await cardBoard();
    if (!board) return;
    const cardId = await openCardOfSubject(board.id, MUST_SUBJECT, mustCardSubjectId(m));
    if (!cardId) return;
    const moved =
      answer === "confirmed"
        ? await landCardAsSystem({ taskId: cardId, toColumnId: board.doneColumnId, label: `${CARD_LABEL}: ${source.name} cleared it` })
        : await waitForSystem(board, cardId);
    if (!moved.ok) console.error("[property] must-do card not moved after it was marked sent", moved.error);
  } catch (e) {
    console.error("[property] must-do card not moved after it was marked sent", e instanceof Error ? e.message : e);
  }
}
