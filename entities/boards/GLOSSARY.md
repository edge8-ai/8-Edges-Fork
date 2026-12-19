# Boards

The Workboard: boards of cards that people move through columns as work goes from planned to
finished, and the subtasks and blockers each card carries.

## Cards

**Card**:
A piece of work on a board. It always sits in one of its own board's columns.
_Avoid_: task, ticket, item

**Subtask**:
A part of a card's work, ticked on the card it belongs to. It sits in no column.
_Avoid_: checklist item, child

**Blocker**:
Something that stops a card's work, recorded on the card and resolved there. It sits in no
column.
_Avoid_: impediment, dependency

## Stage

**Stage**:
Where a card is in its life: open, done or set aside. A card's column decides its stage; a
subtask's or a blocker's own tick decides theirs.
_Avoid_: status, state

**Open**:
The stage of work still to do: a card in any column other than its board's Done column or Not
Doing column.
_Avoid_: active, in progress

**Done**:
The stage of finished work: a card in its board's Done column.
_Avoid_: completed, finished, shipped

**Set aside**:
The stage of work closed without being finished: a card in its board's Not Doing column.
_Avoid_: not doing, cancelled, dropped

**Closed**:
Done or set aside: no longer work on the board.
_Avoid_: resolved, finished

**Finish date**:
The day a card became done. Only a done card has one; a set-aside card was never finished, so
it has none.
_Avoid_: completion date, closed date

## Columns

**Column**:
One of a board's ordered lists that a card sits in, such as To do, Doing, Waiting, Done and Not
Doing.
_Avoid_: lane, stage, status

**Done column**:
The column that makes a card done.
_Avoid_: done lane

**Not Doing column**:
The column that sets a card aside.
_Avoid_: not-doing lane, set-aside column
