import { activeBoardsWithMetadata, columnsOfBoard } from "@/entities/boards";
import { mustRows } from "@/kernel/data/read";
import type { MustCardsMode } from "../lib/must-cards-report";
import type { CardColumn } from "../lib/must-cards";
import { metaOf } from "../lib/pin-handover";

// The Workboard board the property cards live on. Chosen in data, never by name: the board whose
// metadata says `property_board: true`. A deployment with no such board keeps no cards, and the lists
// work without them. Must-do cards are only reported until the same metadata says
// `property_must_cards: "write"`, so an agency reads what would be opened before anything is.

/** Who the board's history says moved a card, when the sync did. */
export const CARD_LABEL = "Property lists";

export type CardBoard = {
  id: string;
  todoColumnId: string;
  doneColumnId: string;
  /** Null on a board with no Waiting column: what would wait goes to To do. */
  waitingColumnId: string | null;
  mustCards: MustCardsMode;
};

/** The property board, or null when no live board is marked as it. A marked board that cannot hold a card raises: that is a mistake in the board, not a choice. */
export async function cardBoard(): Promise<CardBoard | null> {
  const boards = mustRows(await activeBoardsWithMetadata(), "[property] the boards");
  const board = boards.find((b) => metaOf(b.metadata).property_board === true);
  if (!board) return null;
  const columns = mustRows(await columnsOfBoard(board.id), "[property] the property board's columns");
  const open = columns.filter((c) => !c.is_done && !c.is_not_doing);
  const done = columns.find((c) => c.is_done);
  if (!open[0] || !done) throw new Error("[property] the property board needs an open column and a Done column");
  return {
    id: board.id,
    todoColumnId: open[0].id,
    doneColumnId: done.id,
    waitingColumnId: open.find((c) => c.name.trim().toLowerCase() === "waiting")?.id ?? null,
    mustCards: metaOf(board.metadata).property_must_cards === "write" ? "write" : "report",
  };
}

/** The column a card sits in while it waits, or while there is something to do. */
export const columnIdOf = (board: CardBoard, column: CardColumn): string => (column === "waiting" ? (board.waitingColumnId ?? board.todoColumnId) : board.todoColumnId);
