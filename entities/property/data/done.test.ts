import { beforeEach, describe, expect, it, vi } from "vitest";
import { ReadFailure } from "@/kernel/data/read";
import { builderFor, calls, resetFake, script } from "@/kernel/data/testing/fake-company-os";

vi.mock("@/kernel/data/supabase", () => ({ companyOsUntyped: { from: (t: string) => builderFor(t) } }));

import { SYNC_MARGIN_MS } from "../lib/done";
import { markDone, readDoneStates, refreshDone, undoDone } from "./done";

// Invented item ids.
const NOW = new Date("2026-11-09T03:00:00Z");
const ago = (ms: number) => new Date(NOW.getTime() - ms).toISOString();

beforeEach(() => resetFake());

describe("readDoneStates", () => {
  it("reads waiting and still-open states by item", async () => {
    script("property_done", { data: [{ item_id: "job:a", still_open_at: null }, { item_id: "task:b", still_open_at: ago(0) }] });
    const states = await readDoneStates(["job:a", "task:b", "task:c"]);
    expect([states.get("job:a"), states.get("task:b"), states.get("task:c")]).toEqual(["waiting", "still-open", undefined]);
  });

  it("raises when the states cannot be read, rather than showing done items as open", async () => {
    script("property_done", { error: { message: "boom" } });
    await expect(readDoneStates(["job:a"])).rejects.toBeInstanceOf(ReadFailure);
  });
});

describe("marking and undoing", () => {
  it("starts the wait again when an item that came back is ticked again", async () => {
    script("property_done", {});
    await markDone({ itemId: "job:a", kind: "job", sourceId: "a", memberId: "m-1", by: "p-1" }, NOW);
    expect(calls[0].payloads[0]).toEqual({ item_id: "job:a", kind: "job", source_id: "a", for_member_id: "m-1", done_by: "p-1", done_at: NOW.toISOString(), still_open_at: null });
    expect(calls[0].options[0]).toEqual({ onConflict: "item_id" });
  });

  it("says so when the write did not work", async () => {
    script("property_done", { error: { message: "nope" } });
    await expect(undoDone("job:a")).rejects.toThrow("undo done: nope");
  });
});

describe("refreshDone", () => {
  const rows = [
    { item_id: "job:closed", done_at: ago(SYNC_MARGIN_MS * 2), still_open_at: null },
    { item_id: "job:open", done_at: ago(SYNC_MARGIN_MS * 3), still_open_at: null },
  ];

  it("after a sync, deletes the closed and marks the still open, each only as it was judged", async () => {
    script("property_done", { data: rows }, {}, {});
    script("property_items", { data: [{ item_id: "job:open" }] });

    expect(await refreshDone(NOW)).toEqual({ closed: 1, stillOpen: 1 });

    const writes = calls.filter((c) => c.table === "property_done").slice(1);
    expect(writes.map((c) => c.ops[0])).toEqual(["delete", "update"]);
    expect(writes[0].filters).toEqual([["eq", "item_id", "job:closed"], ["eq", "done_at", rows[0].done_at]]);
    expect(writes[1].filters).toEqual([["eq", "item_id", "job:open"], ["eq", "done_at", rows[1].done_at], ["is", "still_open_at", null]]);
  });

  it("asks nothing about items when nothing is marked done", async () => {
    script("property_done", { data: [] });
    expect(await refreshDone(NOW)).toEqual({ closed: 0, stillOpen: 0 });
    expect(calls).toHaveLength(1);
  });

  it("closes nothing when the open items cannot be read", async () => {
    script("property_done", { data: rows });
    script("property_items", { error: { message: "timeout" } });
    await expect(refreshDone(NOW)).rejects.toBeInstanceOf(ReadFailure);
    expect(calls.filter((c) => c.table === "property_done")).toHaveLength(1);
  });
});
