# ADR 0037 — A card's column decides its stage, and the database enforces it

Date: 2026-11-29. Status: proposed; accepted when its migration merges (card O2.160).

This applies ADR 0011 (a deal's stage decides its status) and ADR 0030 (a rule every writer must
obey lives in the database) to Workboard cards. It departs from ADR 0011 in one place: a write
that contradicts the rule is refused, not ignored.

## Context

A card holds its stage twice: in `tasks.status` (open, done, not_doing) and in its column, whose
`is_done` and `is_not_doing` flags say the same thing. Which of the two was the truth depended on
who asked:

- The board shows the column. Every App write (`bearCard`, `landCard`) sets `status` from it
  through `stageOfColumn`.
- Most readers (the calendar, My Week, counts, reports) read `status`. Four read `laneStage`,
  which lets the column override it (W.111).
- The close trigger `tasks_children_follow_card` fires on a change to `status`.
- Writers outside the App (the workboard-cards skill, `scripts/board/card-status.mjs`, other
  scripts, hand-run SQL) set `status`, the column and `completed_at` by hand. One script reopened
  a card by its status alone.

On 2026-11-29, 1 of 2,759 top-level cards disagreed with its column, 1 sat in another board's
column, 1 done card had no finish date and 7 set-aside cards had one. Children drifted further:
1,906 subtasks and blockers carried a column that nothing in the App reads, and 74 of those
columns contradicted the child's own status. Cards agreed only because almost every close went
through the App. As in ADR 0011, the writers that go around it are standing tools, not accidents.

## Decision

**A top-level card's column is its stage. A trigger on `company_os.tasks` sets `status` and
`completed_at` from the column on every insert and update, and refuses a write that contradicts
it.**

- **Insert.** The column sets the stage and the finish date. A finish date the writer supplies is
  kept only in a Done column. An insert is never refused for its status, because the column's
  default `open` cannot be told apart from a typed one.
- **Update that changes `status`** to something the card's column contradicts: refused, with an
  error that names the fix (move the card to its board's Done column, or to its Not Doing
  column).
- **Update that leaves `status` alone:** `status` is set from the column, so an edit to any other
  field puts a disagreeing row right.
- **The finish date.** Entering a Done column sets it to now, unless the write gives one. Staying
  in Done keeps it, and correcting it there is allowed; clearing it there is refused. Leaving Done
  clears it. A finish date written on a card outside its Done column is refused.
- **A card always sits in a column of its own board.** A card with no column, or with another
  board's column, is refused.
- **A column's kind is fixed while it holds a card.** A guard on `company_os.board_columns`
  refuses a change to `is_done` or `is_not_doing` while any card, live or archived, sits in the
  column. The App never changes these flags after a column is made; the guard holds every other
  writer to the same. A column with no card may change kind.

**A subtask's or a blocker's own tick is its stage, and a child has no column.** The trigger
clears any column written on a child. The close trigger still closes a card's open children with
the card, and no longer moves them into the card's column.

The close trigger changes from `AFTER UPDATE OF status` to `AFTER UPDATE … WHEN (old.status IS
DISTINCT FROM new.status)`. A column-specific trigger fires only when the statement names that
column, and ignores what a BEFORE trigger changed. A column-only move to Done would otherwise
finish the card and leave its children open. The new trigger's name sorts before
`tasks_sprint_sets_due_date`, which reads `new.status`, so that trigger sees the stage the column
decided.

The App keeps `stageOfColumn` as a mirror of this rule, not the place it is decided. `bearCard`
and `landCard` need the stage before the write, to close children and to tell the caller whether
the card finished, which is ADR 0030's second exception. (They also published
`board.card.completed` until O2.161, on 2026-12-06, moved that announcement into the database.) `laneStage` is deleted, because a
disagreeing row can no longer exist. Writers outside the App move the column and nothing else.

## Considered options

- **Overwrite a contradicting status silently, as ADR 0011 does for deals.** Rejected. The
  writers that set status by hand are mostly agents, and a write that succeeds while changing
  nothing lets an agent report a card done that is not. A refusal teaches the fix at the moment
  of the mistake.
- **Treat a status write as a move**, so that `status = 'done'` moves the card to Done. Rejected:
  status becomes an input again, and a write that sets both fields to disagreeing values has no
  right answer.
- **Make `status` the truth and derive the column.** Impossible: an open card's status cannot say
  whether it is in To do, Doing or Waiting.
- **Drop `status`.** Rejected for now, as in ADR 0011. About three hundred read sites use it, and a
  copy the database keeps gives them the same guarantee without the sweep. A generated column
  cannot read another table's flags.
- **Re-decide every card in a column when the column changes kind.** Rejected: it is a mass
  write that finishes or reopens cards, and closes their children, without anyone moving a card.
- **A child's column follows its card's**, on every move or only on close (the 2026-10-26
  migration). Rejected: a column on a child is a second field whose only possible use is to
  disagree with the tick, and a question about what is in Doing should count cards.

## Consequences

- Finishing a card in SQL is a column move. Since O2.161 (2026-12-06) the database announces it:
  entering done writes `board.card.completed` to the outbox, and the App's landing no longer
  publishes it, so every close has one announcer whoever made it. Since O2.162 the database also
  writes the move log, taking the mover and the note from `stage_moved_by` and
  `stage_move_note`, set in the same statement as the move, as ADR 0011 does for deals.
- The workboard-cards skill's templates set the column only. Its `status_column_disagree` audit
  goes, since the database refuses that row; its `open_under_closed` audit stays.
- A client fork receives the trigger with the generated schema but not the backfill. Its
  disagreeing rows are put right the next time each one is written.
- The proof is a rolled-back transaction with one planted write per rule, recorded in the
  migration's pull request for db-review.
- Reopening this means answering how a card may be finished while its column says otherwise, and
  which of the two a report should believe.
