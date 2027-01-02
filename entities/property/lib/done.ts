// Done: what somebody ticked here for an item the property system cannot be told about. Until a sync
// has looked, the item waits, off the list; an item the property system has closed takes its row
// with it; and one it still has open comes back, marked. The views and counts never change for a
// Done, because the property system still has the item open. Pure; data/done.ts reads and writes.

/** waiting: marked done, not yet seen by a sync. still-open: a later sync found it open. */
export type DoneState = "waiting" | "still-open";

/**
 * How long after a Done a sync must finish before it may judge it. A sync reads for a minute or two;
 * one that started before the Done read the item open, and would wrongly mark it still open. Past
 * this margin, the sync that finishes surely started after the Done.
 */
export const SYNC_MARGIN_MS = 5 * 60_000;

export type DoneRow = { item_id: string; done_at: string; still_open_at: string | null };

/** What a complete sync does to each Done: which rows go (closed in the property system) and which to mark still open. */
export function judgeDone(rows: readonly DoneRow[], openItemIds: ReadonlySet<string>, now: Date): { close: string[]; stillOpen: string[] } {
  const close: string[] = [];
  const stillOpen: string[] = [];
  for (const r of rows) {
    if (!openItemIds.has(r.item_id)) close.push(r.item_id);
    else if (!r.still_open_at && now.getTime() - new Date(r.done_at).getTime() >= SYNC_MARGIN_MS) stillOpen.push(r.item_id);
  }
  return { close, stillOpen };
}
