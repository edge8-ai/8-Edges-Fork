import { bearCard, editSyncedCard, ensureMember, landCardAsSystem } from "@/entities/boards";
import { shortDay, zonedClock } from "@/kernel/config/dates";
import type { Json } from "@/kernel/data/supabase/database.types";
import { MUST_SUBJECT } from "../lib/kinds";
import { mustCardFacts, mustCardTitle } from "../lib/must-card-words";
import { SYNC_CLOSED_AT, mustCardPriority, type CardClose, type MustCardPlan } from "../lib/must-cards";
import type { MustCardsReport } from "../lib/must-cards-report";
import { mustDoText, type Phrasebook } from "../lib/must-words";
import { WAS_PINNED, tookOverNote, type WasPinned } from "../lib/pin-handover";
import { CARD_LABEL, columnIdOf, type CardBoard } from "./card-board";

// Writes a must-do card plan, one write per card. Every failure is kept and the rest go on: nothing
// here may fail the sync.

type Written = NonNullable<MustCardsReport["written"]>;

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
/** What a write answers: null, or what went wrong. */
type Failure = string | null;
const failureOf = (r: { ok: true } | { ok: false; error: string }): Failure => (r.ok ? null : r.error);

export async function writePlan(
  board: CardBoard,
  plan: MustCardPlan,
  words: { book: Phrasebook; zone: string },
  /** The pin each opening card takes over, by card key. */
  wasPinned: ReadonlyMap<string, WasPinned>,
  failures: string[],
): Promise<Written> {
  const { book, zone } = words;
  const written: Written = { opened: 0, closed: 0, redated: 0, reassigned: 0, reopened: 0, sent_back: 0, brought_back: 0, stamped: 0 };
  const each = async <T>(cards: readonly T[], count: keyof Written, nameOf: (card: T) => string, write: (card: T) => Promise<Failure>) => {
    for (const card of cards) {
      try {
        const failure = await write(card);
        if (failure === null) written[count] += 1;
        else failures.push(`${nameOf(card)}: ${failure}`);
      } catch (e) {
        failures.push(`${nameOf(card)}: ${message(e)}`);
      }
    }
  };
  /** Whoever a card goes to can open the board it is on. A card is written all the same when this fails. */
  const joined = new Set<string>();
  const join = async (personId: string | null) => {
    if (!personId || joined.has(personId)) return;
    joined.add(personId);
    const error = await ensureMember(board.id, personId);
    if (error) failures.push(`add ${personId} to the board: ${error}`);
  };
  const closeLabel: Record<CardClose["reason"], string> = {
    cleared: `${CARD_LABEL}: ${book.system} cleared it`,
    next_stage: `${CARD_LABEL}: ${book.system} cleared it`,
    // A rule being tried out again is not the system clearing the must do.
    shadow: `${CARD_LABEL}: its rule is being tried out again`,
  };
  const stillOpen = `${CARD_LABEL}: still open in ${book.system}`;

  for (const o of plan.open) {
    try {
      const took = wasPinned.get(o.key);
      const born = await bearCard({
        card: {
          board_id: board.id,
          board_column_id: columnIdOf(board, o.column),
          title: mustCardTitle(book, o.must),
          description: mustDoText(book, o.must).evidence,
          priority: mustCardPriority(o.must),
          assignee_id: o.assignee.personId,
          due_date: o.dueDate,
          subject_type: MUST_SUBJECT,
          subject_id: o.subjectId,
          metadata: {
            source: "property",
            must_id: o.must.id,
            stage: o.must.stage,
            rule_key: o.must.rule,
            owner_member_id: o.must.ownerId,
            ...mustCardFacts(book, o.must),
            ...(took ? { [WAS_PINNED]: took } : {}),
          },
        },
        actor: { label: CARD_LABEL, personId: null, isAdmin: true },
        logNote: took ? tookOverNote(took, zone) : `Opened for a must do in ${book.system}`,
      });
      if (born.ok) {
        written.opened += 1;
        await join(o.assignee.personId);
      } else if (born.code !== "23505") {
        // 23505: another run opened it a moment ago, and the unique index refused this one.
        failures.push(`open ${o.key}: ${born.error}`);
      }
    } catch (e) {
      failures.push(`open ${o.key}: ${message(e)}`);
    }
  }

  await each(plan.close, "closed", (c) => `close ${c.cardId}`, async (c) => {
    // The mark and completed_at are one moment in one write, so a later close by a person tells them apart.
    const at = new Date().toISOString();
    return failureOf(
      await landCardAsSystem({ taskId: c.cardId, toColumnId: board.doneColumnId, label: closeLabel[c.reason], also: { completed_at: at, metadata: { ...c.metadata, [SYNC_CLOSED_AT]: at } as Json } }),
    );
  });
  await each(plan.redate, "redated", (r) => `redate ${r.cardId}`, async (r) => (await editSyncedCard(r.cardId, { due_date: r.to }, MUST_SUBJECT)).error?.message ?? null);
  await each(plan.reassign, "reassigned", (r) => `reassign ${r.cardId}`, async (r) => {
    // The new owner goes into the metadata with the assignee, so the next run sees no change.
    const { error } = await editSyncedCard(r.cardId, { assignee_id: r.to.personId, metadata: r.metadata as Json }, MUST_SUBJECT);
    if (!error) await join(r.to.personId);
    return error?.message ?? null;
  });
  await each(plan.reopen, "reopened", (r) => `reopen ${r.cardId}`, async (r) =>
    failureOf(await landCardAsSystem({ taskId: r.cardId, toColumnId: columnIdOf(board, r.column), label: stillOpen })),
  );
  await each(plan.sendBack, "sent_back", (s) => `send back ${s.cardId}`, async (s) =>
    failureOf(
      await landCardAsSystem({
        taskId: s.cardId,
        toColumnId: columnIdOf(board, s.column),
        label: stillOpen,
        note: `Back from Not Doing: ${book.system} still has this open. Clear it there and this card closes itself.`,
      }),
    ),
  );
  await each(plan.bringBack, "brought_back", (b) => `bring back ${b.cardId}`, async (b) => {
    const moved = await landCardAsSystem({
      taskId: b.cardId,
      toColumnId: columnIdOf(board, b.column),
      label: `${CARD_LABEL}: due again`,
      // Whoever finished it reads when it closed and why it is open again.
      note: `Back from Done: this card closed on ${shortDay(zonedClock(b.closedAt, zone).date)} and is open again. It reads: ${mustDoText(book, b.must).evidence}. It's the same card, not a new one, and it closes itself once that clears.`,
      also: { due_date: b.dueDate, assignee_id: b.to.personId, metadata: b.metadata as Json },
    });
    if (moved.ok) await join(b.to.personId);
    return failureOf(moved);
  });
  await each(plan.stamp, "stamped", (t) => `stamp ${t.cardId}`, async (t) => (await editSyncedCard(t.cardId, { metadata: t.metadata as Json }, MUST_SUBJECT)).error?.message ?? null);
  return written;
}
