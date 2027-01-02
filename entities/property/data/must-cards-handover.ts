import { editSyncedCard, liveCardsOfSubjectsOnBoard } from "@/entities/boards";
import type { Json } from "@/kernel/data/supabase/database.types";
import { peopleOnRecord } from "@/kernel/identity/team-people";
import { MUST_SUBJECT } from "../lib/kinds";
import { WAS_PINNED, metaOf, wasPinnedOf, type WasPinned } from "../lib/pin-handover";
import type { CardBoard } from "./card-board";
import { closePinIntoMustCard, readOpenPinsOfItems, type OpenPin } from "./pins";

// A pin whose item became a must do closes into the must do's own card, and both cards say so, so one
// thing to do is one card. Two steps around the must-do cards' write: before it, which pins are taken
// over, so a card opened this run is born saying so; after it, once every card is written, the pins
// close and a card that was already open learns which pin it took.

/** A live must do whose item may have a pin: its card's key, subject and title, and its item. */
export type HandoverWant = { key: string; subjectId: string; itemId: string; title: string };
type Handover = { want: HandoverWant; pin: OpenPin; wasPinned: WasPinned };

/** The open pins of these must dos' items, with who pinned each. The first must do of an item takes its pin. */
export async function readHandovers(board: CardBoard, wants: readonly HandoverWant[]): Promise<Handover[]> {
  const byItem = new Map<string, HandoverWant>();
  for (const w of wants) if (!byItem.has(w.itemId)) byItem.set(w.itemId, w);
  const pins = await readOpenPinsOfItems(board.id, new Set(byItem.keys()));
  const people = await peopleOnRecord([...new Set(pins.flatMap((p) => p.by ?? []))]);
  return pins.flatMap((pin) => {
    const want = byItem.get(pin.itemId);
    return want ? [{ want, pin, wasPinned: { card_id: pin.id, by: pin.by, by_name: pin.by ? (people.get(pin.by)?.name ?? null) : null, on: pin.on } }] : [];
  });
}

/** The pin each opening card takes over, by card key. */
export const wasPinnedByKey = (handovers: readonly Handover[]): Map<string, WasPinned> => new Map(handovers.map((h) => [h.want.key, h.wasPinned]));

/**
 * Once the cards are written: each pin closes into its must do's open card. Never throws, since the
 * cards are written by now and the run has them to report: whatever fails is kept, and the rest go on.
 */
export async function closeHandedOverPins(board: CardBoard, handovers: readonly Handover[]): Promise<{ closed: number; failures: string[] }> {
  try {
    return await closeEach(board, handovers);
  } catch (e) {
    return { closed: 0, failures: [`pins of must dos: ${e instanceof Error ? e.message : String(e)}`] };
  }
}

async function closeEach(board: CardBoard, handovers: readonly Handover[]): Promise<{ closed: number; failures: string[] }> {
  const out = { closed: 0, failures: [] as string[] };
  const cards = await liveCardsOfSubjectsOnBoard(board.id, MUST_SUBJECT, [...new Set(handovers.map((h) => h.want.subjectId))]);
  const cardOf = new Map(cards.flatMap((c) => (c.subject_id && c.status === "open" ? [[c.subject_id, c] as const] : [])));
  const on = new Date().toISOString();
  for (const { want, pin, wasPinned } of handovers) {
    const card = cardOf.get(want.subjectId);
    if (!card) {
      out.failures.push(`close pin ${pin.id}: no open card for ${want.key}`);
      continue;
    }
    if (!wasPinnedOf(card.metadata)) {
      const { error } = await editSyncedCard(card.id, { metadata: { ...metaOf(card.metadata), [WAS_PINNED]: wasPinned } as Json }, MUST_SUBJECT);
      if (error) {
        out.failures.push(`record pin ${pin.id} on ${card.id}: ${error.message}`);
        continue;
      }
    }
    const failure = await closePinIntoMustCard(board, pin, { card_id: card.id, title: want.title, on });
    if (failure) out.failures.push(failure);
    else out.closed += 1;
  }
  return out;
}
