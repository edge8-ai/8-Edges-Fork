import { mustPages, mustPagesIn } from "@/kernel/data/read";
import { judgeDone, type DoneRow, type DoneState } from "../lib/done";
import { mustWrite, propertyDb } from "./db";

/** Done states for the items on screen, by item id. */
export async function readDoneStates(itemIds: readonly string[]): Promise<Map<string, DoneState>> {
  const rows = await mustPagesIn<Pick<DoneRow, "item_id" | "still_open_at">>(itemIds, "[property] what is marked done", (slice, from, to) =>
    propertyDb.from("property_done").select("item_id, still_open_at").in("item_id", slice).order("item_id").range(from, to),
  );
  return new Map(rows.map((r) => [r.item_id, r.still_open_at ? "still-open" : "waiting"]));
}

/** Marks an item done for the person whose list it is on. Ticking it again starts the wait again. */
export async function markDone(d: { itemId: string; kind: string; sourceId: string; memberId: string; by: string | null }, now = new Date()): Promise<void> {
  mustWrite(
    await propertyDb
      .from("property_done")
      .upsert(
        { item_id: d.itemId, kind: d.kind, source_id: d.sourceId, for_member_id: d.memberId, done_by: d.by, done_at: now.toISOString(), still_open_at: null },
        { onConflict: "item_id" },
      ),
    "mark done",
  );
}

/** Not done, or Undo: the item is simply open again. */
export async function undoDone(itemId: string): Promise<void> {
  mustWrite(await propertyDb.from("property_done").delete().eq("item_id", itemId), "undo done");
}

/** After a complete sync: the Dones the property system closed go, and the ones it still has open come back marked. */
export async function refreshDone(now = new Date()): Promise<{ closed: number; stillOpen: number }> {
  const rows = await mustPages<DoneRow>("[property] every done", (from, to) =>
    propertyDb.from("property_done").select("item_id, done_at, still_open_at").order("item_id").range(from, to),
  );
  const open = await mustPagesIn<{ item_id: string }>(rows.map((r) => r.item_id), "[property] the done items still open", (slice, from, to) =>
    propertyDb.from("property_items").select("item_id").in("item_id", slice).order("item_id").range(from, to),
  );
  const { close, stillOpen } = judgeDone(rows, new Set(open.map((o) => o.item_id)), now);
  // One row a write: a run judges a handful, and a filter by a list of ids has a length limit.
  const doneAt = new Map(rows.map((r) => [r.item_id, r.done_at]));
  for (const id of close) {
    // Only the Done that was judged: one ticked again since is a new one, not yet looked at.
    mustWrite(await propertyDb.from("property_done").delete().eq("item_id", id).eq("done_at", doneAt.get(id)), "close a done");
  }
  for (const id of stillOpen) {
    mustWrite(
      await propertyDb.from("property_done").update({ still_open_at: now.toISOString() }).eq("item_id", id).eq("done_at", doneAt.get(id)).is("still_open_at", null),
      "mark a done still open",
    );
  }
  return { closed: close.length, stillOpen: stillOpen.length };
}
