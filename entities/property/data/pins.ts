import {
  bearCard,
  editSyncedCard,
  ensureMember,
  landCardAsSystem,
  openCardOfSubject,
  openCardsOfFamily,
  openSubjectsOfFamily,
} from "@/entities/boards";
import { isUuid } from "@/kernel/config/slug";
import { mustPagesIn } from "@/kernel/data/read";
import type { Json } from "@/kernel/data/supabase/database.types";
import type { PropertyItem } from "../lib/items";
import { MUST_SUBJECT, PIN_SUBJECTS, itemIdOfPin, kindLabel, pinSubjectOf } from "../lib/kinds";
import { PIN_PRIORITY } from "../lib/must-cards";
import { BECAME_MUST, metaOf, type BecameMust } from "../lib/pin-handover";
import { CARD_LABEL, cardBoard, type CardBoard } from "./card-board";
import { propertyDb } from "./db";

// A pin: a card on the property board linked to one item on someone's list, through the card's subject
// (property:<kind> and the record's id). The property system holds the process; the card only keeps the
// item in sight, so it has no checklist and no stage of its own.
//
// An item has one open pin at a time, held by a unique index. A closed one does not stop it being
// pinned again. The card closes when the item leaves the lists and its due date follows the item's,
// both after each sync.
//
// Must-do cards share the board and the property: family and are not pins: every read here leaves them
// out, so refreshing pins never closes a must do's card.

const PINS = { prefix: PIN_SUBJECTS, except: MUST_SUBJECT };

export type PinOutcome = { ok: true; cardId: string; already: boolean } | { ok: false; error: string };

type PinTarget = Pick<PropertyItem, "id" | "kind" | "sourceId" | "title" | "address" | "unitId" | "date">;

/**
 * Pins an item from a person's own list. The card is theirs, and says whose list it came from: a
 * login can be read as someone else's, so the list is not always named after the person.
 */
export async function pinItem(input: { item: PinTarget; list: { memberId: string; name: string | null }; by: { personId: string; label: string } }): Promise<PinOutcome> {
  const { item, list, by } = input;
  const board = await cardBoard();
  if (!board) return { ok: false, error: "No Workboard board is set up for property cards yet." };
  // A card's subject is a uuid, so a system whose records are numbered another way has no pins.
  if (!isUuid(item.sourceId)) return { ok: false, error: "This record can't be pinned: its id is not one a card can carry." };

  const subject = pinSubjectOf(item.id);
  const existing = await openCardOfSubject(board.id, subject, item.sourceId);
  if (existing) return { ok: true, cardId: existing, already: true };

  const born = await bearCard({
    card: {
      board_id: board.id,
      board_column_id: board.todoColumnId,
      title: [kindLabel(item.kind), item.title, item.address].filter(Boolean).join(" · "),
      priority: PIN_PRIORITY,
      assignee_id: by.personId,
      due_date: item.date,
      subject_type: subject,
      subject_id: item.sourceId,
      metadata: {
        source: "property",
        item_id: item.id,
        ...(item.unitId ? { unit_id: item.unitId } : {}),
        pinned_by: by.personId,
        pinned_for_member: list.memberId,
        pinned_for: list.name,
      },
    },
    actor: { label: CARD_LABEL, personId: by.personId, isAdmin: true },
    logNote: `Pinned from the property lists by ${by.label}`,
  });
  if (!born.ok) {
    // Another pin of it landed a moment ago, and the unique index refused this one.
    const raced = born.code === "23505" ? await openCardOfSubject(board.id, subject, item.sourceId) : null;
    return raced ? { ok: true, cardId: raced, already: true } : { ok: false, error: born.error };
  }
  const memberError = await ensureMember(board.id, by.personId);
  if (memberError) console.error("[property] pin: could not add its owner to the board", memberError);
  return { ok: true, cardId: born.id, already: false };
}

/** Which of these items have an open pin, so a row can say so. */
export async function readPinnedItemIds(items: readonly Pick<PropertyItem, "sourceId">[]): Promise<Set<string>> {
  // Asking about an id that is not a uuid would fail the whole read, and the list with it.
  const sourceIds = [...new Set(items.map((i) => i.sourceId))].filter(isUuid);
  if (sourceIds.length === 0) return new Set();
  const board = await cardBoard();
  if (!board) return new Set();
  const rows = await openSubjectsOfFamily(board.id, PINS, sourceIds);
  return new Set(rows.flatMap((r) => itemIdOfPin(r.subject_type, r.subject_id) ?? []));
}

/** An open pin: its card, its item, who pinned it and when, and its metadata. */
export type OpenPin = { id: string; itemId: string; by: string | null; on: string; dueOn: string | null; metadata: Record<string, unknown> };

async function readOpenPins(boardId: string): Promise<OpenPin[]> {
  const rows = await openCardsOfFamily(boardId, PINS);
  return rows.flatMap((r) => {
    const itemId = itemIdOfPin(r.subject_type, r.subject_id);
    if (!itemId) return [];
    const metadata = metaOf(r.metadata);
    return [{ id: r.id, itemId, by: typeof metadata.pinned_by === "string" ? metadata.pinned_by : null, on: r.created_at, dueOn: r.due_date, metadata }];
  });
}

/** The open pins of these items: ones that are must dos now, whose pins close into the must do's own card. */
export async function readOpenPinsOfItems(boardId: string, itemIds: ReadonlySet<string>): Promise<OpenPin[]> {
  return itemIds.size === 0 ? [] : (await readOpenPins(boardId)).filter((p) => itemIds.has(p.itemId));
}

/** Closes a pin into the must do's card that carries its item now, and says so on the pin. Returns the failure, or null. */
export async function closePinIntoMustCard(board: CardBoard, pin: OpenPin, into: BecameMust): Promise<string | null> {
  const moved = await landCardAsSystem({
    taskId: pin.id,
    toColumnId: board.doneColumnId,
    label: `${CARD_LABEL}: now a must do`,
    note: `Now a must do, on a card of its own: ${into.title}`,
    also: { metadata: { ...pin.metadata, [BECAME_MUST]: into } as Json },
  });
  return moved.ok ? null : `close pin ${pin.id}: ${moved.error}`;
}

export type PinRefresh = { closed: number; redated: number; failures: string[] };

/**
 * After a complete sync: closes every open pin whose item has left the lists, and moves every other
 * pin's due date to its item's. A pin with no property gains its item's. A write that fails is kept,
 * and the rest go on.
 */
export async function refreshPins(board: CardBoard): Promise<PinRefresh> {
  const out: PinRefresh = { closed: 0, redated: 0, failures: [] };
  const pins = await readOpenPins(board.id);
  const items = await mustPagesIn<{ item_id: string; item_date: string | null; unit_id: string | null }>(
    pins.map((p) => p.itemId),
    "[property] the pinned items",
    (slice, from, to) => propertyDb.from("property_items").select("item_id, item_date, unit_id").in("item_id", slice).order("item_id").range(from, to),
  );
  const open = new Map(items.map((i) => [i.item_id, i]));
  for (const pin of pins) {
    const item = open.get(pin.itemId);
    if (!item) {
      const moved = await landCardAsSystem({ taskId: pin.id, toColumnId: board.doneColumnId, label: `${CARD_LABEL}: the item left the list` });
      if (moved.ok) out.closed += 1;
      else out.failures.push(`close ${pin.id}: ${moved.error}`);
      continue;
    }
    const redate = item.item_date !== pin.dueOn;
    const addUnit = item.unit_id !== null && !pin.metadata.unit_id;
    if (!redate && !addUnit) continue;
    const { error } = await editSyncedCard(pin.id, {
      ...(redate ? { due_date: item.item_date } : {}),
      ...(addUnit ? { metadata: { ...pin.metadata, unit_id: item.unit_id } as Json } : {}),
    });
    if (error) out.failures.push(`update ${pin.id}: ${error.message}`);
    else if (redate) out.redated += 1;
  }
  return out;
}
