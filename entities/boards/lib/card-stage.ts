import type { TaskStatus } from "./types";

// A card's stage, asked in one vocabulary (A.42).
//
// A card is open, done, or set aside (Not Doing, 2026-09-24). The database
// stores that as `tasks.status`, and every write keeps storing it. Before this
// module the question "is this card still work?" was asked three ways: about
// sixty sites compared the stored string, two functions in two files held the
// column rule (one for writers, one for readers), and the planning page tested
// a lane id of its own. Adding Not Doing was a 28-file sweep for that reason.
// Every reader now asks here, and an ESLint rail (eslint.config.mjs, A.42)
// refuses a bare comparison anywhere else in the entity. The database now
// decides a card's stage from its column (ADR 0037) and this module mirrors
// that rule, so the next stage is a change to the trigger and to this file
// rather than another sweep.
//
// Server- and browser-safe on purpose (no server code): the board's UI asks the
// same questions the loaders and crons do.

/** The two flags a column carries that decide a card's stage. */
export type ColumnFlags = { is_done: boolean; is_not_doing?: boolean | null };

/** Anything that carries a stored or lane status: a task row, a card, a child. A status not known is no stage. */
type Staged = { readonly status?: string | null };

/**
 * The stored values, for a server read that filters on the stage:
 * `.eq("status", OPEN_STATUS)` names the question where the literal named a
 * string. Writes may use them too; the database's own vocabulary is unchanged.
 */
export const OPEN_STATUS = "open" satisfies TaskStatus;
export const DONE_STATUS = "done" satisfies TaskStatus;
export const SET_ASIDE_STATUS = "not_doing" satisfies TaskStatus;
/** Both closed stages as a PostgREST list: `.not("status", "in", CLOSED_STATUS_LIST)`. */
export const CLOSED_STATUS_LIST = `(${DONE_STATUS},${SET_ASIDE_STATUS})`;

/**
 * The status a card takes in a column. This is a mirror of the database's
 * rule, not the place the rule is decided: a trigger on `company_os.tasks`
 * sets a top-level card's status from its column on every write and refuses
 * a write that contradicts it (ADR 0037). Card birth (bearCard) and the
 * landing (landCard) still need the stage before they write, to close the
 * card's children and to tell a caller whether the card finished, which is
 * ADR 0030's second exception. `board.card.completed` is the database's to
 * announce since O2.161. A new stage is therefore two edits: the trigger, and this
 * function. card-stage.test.ts reads the trigger's newest definition from the
 * migrations and fails until both give every column the same stage.
 */
export function stageOfColumn(column: ColumnFlags): TaskStatus {
  if (column.is_done) return DONE_STATUS;
  return column.is_not_doing ? SET_ASIDE_STATUS : OPEN_STATUS;
}

/** Still work: neither finished nor set aside. */
export function isOpen(card: Staged): boolean {
  return card.status === OPEN_STATUS;
}

/** Finished. */
export function isDone(card: Staged): boolean {
  return card.status === DONE_STATUS;
}

/** Closed without being finished (Not Doing). */
export function isSetAside(card: Staged): boolean {
  return card.status === SET_ASIDE_STATUS;
}

/**
 * Off the board's work, either way: done or set aside. Not quite `!isOpen`
 * for a loose string, so a site that asked "neither done nor Not Doing"
 * keeps asking exactly that.
 */
export function isClosed(card: Staged): boolean {
  return isDone(card) || isSetAside(card);
}

/**
 * The board index's two numbers per board: its open work and its finished
 * work, each row counted by its stored stage, as the Workboard places the
 * same row. A set-aside card is in neither count.
 *
 * The index used to count the stored status while the Workboard read the
 * lane, so a card moved into Done by a hand-run update counted as open on
 * the index and as done on the board it opened. The database now sets the
 * status from the column on every write (ADR 0037), so the stored stage and
 * the lane cannot disagree and both surfaces read the stored stage.
 */
export function stageCountsByBoard(rows: Iterable<{ board_id: string; status: string }>): Map<string, { open: number; done: number }> {
  const counts = new Map<string, { open: number; done: number }>();
  for (const row of rows) {
    if (isSetAside(row)) continue;
    const c = counts.get(row.board_id) ?? { open: 0, done: 0 };
    if (isDone(row)) c.done += 1;
    else c.open += 1;
    counts.set(row.board_id, c);
  }
  return counts;
}
