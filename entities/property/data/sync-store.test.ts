import { beforeEach, describe, expect, it, vi } from "vitest";
import { builderFor, calls, resetFake, script } from "@/kernel/data/testing/fake-company-os";

vi.mock("@/kernel/data/supabase", () => ({ companyOsUntyped: { from: (table: string) => builderFor(table) } }));

import { countOurs, markRecordsGone, openIds, syncStore } from "./sync-store";

beforeEach(() => resetFake());

describe("the sync's store", () => {
  it("reads each cursor's change counter as text, so an int64 keeps every digit", async () => {
    script("property_sync_cursors", { data: [{ resource: "contacts", last_change: "9007199254740993", completed_at: null }] });
    const cursors = await syncStore.readCursors();
    expect(calls[0].columns).toContain("last_change::text");
    expect(cursors.get("contacts")).toEqual({ change: "9007199254740993", completedAt: null });
  });

  it("raises when the cursors cannot be read", async () => {
    script("property_sync_cursors", { error: { message: "timeout" } });
    await expect(syncStore.readCursors()).rejects.toThrow("timeout");
  });

  it("reads the stored hashes page by page, without the rows themselves", async () => {
    const page = Array.from({ length: 1000 }, (_, i) => ({ id: `t${String(i).padStart(4, "0")}`, content_hash: "h", is_present: true }));
    script("property_tenancies", { data: page }, { data: [{ id: "t9999", content_hash: null, is_present: false }] });
    const hashes = await syncStore.readHashes("property_tenancies", "content_hash");
    expect(hashes.size).toBe(1001);
    expect(hashes.get("t0000")).toEqual({ hash: "h", present: true });
    expect(hashes.get("t9999")).toEqual({ hash: null, present: false });
    expect(calls[0].columns).toBe("id, content_hash, is_present");
    expect(calls[1].filters).toContainEqual(["gt", "id", "t0999"]);
  });

  it("reads hashes of a table with no presence flag, and calls its rows present", async () => {
    script("property_inspections", { data: [{ id: "i1", content_hash: "h" }] });
    const hashes = await syncStore.readHashes("property_inspections", "content_hash");
    expect(calls[0].columns).toBe("id, content_hash");
    expect(hashes.get("i1")).toEqual({ hash: "h", present: true });
    // Only rows the feed has returned: the history load's need no comparing.
    expect(calls[0].filters).toContainEqual(["not", "source_change", "is", null]);
  });

  it("raises when the hashes cannot be read", async () => {
    script("property_tenancies", { error: { message: "timeout" } });
    await expect(syncStore.readHashes("property_tenancies", "balance_hash")).rejects.toThrow("timeout");
  });

  it("patches rows in the columns they name", async () => {
    script("property_tenancies", { data: null });
    await syncStore.patch("property_tenancies", [{ id: "t1", arrears_amount: 5 }]);
    expect(calls[0].payloads[0]).toEqual([{ id: "t1", arrears_amount: 5 }]);
    expect(calls[0].options[0]).toEqual({ onConflict: "id" });
  });

  it("marks only the rows named, says when, and clears a balance's hash with its arrears", async () => {
    script("property_tenancies", { data: null });
    await syncStore.markAbsent("property_tenancies", "balance", ["t1"]);
    expect(calls[0].payloads[0]).toEqual([{ id: "t1", arrears_days: null, arrears_amount: null, balance_hash: null, changed_at: expect.any(String) }]);
    expect(calls[0].options[0]).toEqual({ onConflict: "id" });
  });

  it("marks many rows in parts, each id once", async () => {
    script("property_members", { data: null }, { data: null });
    await syncStore.markAbsent("property_members", "absent", Array.from({ length: 501 }, (_, i) => `m${i}`));
    const parts = calls.map((c) => c.payloads[0] as { id: string; is_present: boolean }[]);
    expect(parts.map((p) => p.length)).toEqual([500, 1]);
    expect(new Set(parts.flat().map((r) => r.id)).size).toBe(501);
    expect(parts.flat().every((r) => r.is_present === false)).toBe(true);
  });

  it("raises a failed write", async () => {
    script("property_units", { error: { message: "statement timeout" } });
    await expect(syncStore.upsert("property_units", [{ id: "u1" }])).rejects.toThrow("property_units upsert: statement timeout");
  });

  it("adds history rows without touching the ones it already has", async () => {
    script("property_jobs", { data: null }, { error: { message: "statement timeout" } });
    await syncStore.insertNew("property_jobs", [{ id: "j1" }]);
    expect(calls[0].options[0]).toEqual({ onConflict: "id", ignoreDuplicates: true });
    await expect(syncStore.insertNew("property_jobs", [{ id: "j1" }])).rejects.toThrow("property_jobs insert: statement timeout");
  });

  it("writes only what a cursor's patch names, and a success's time with it", async () => {
    script("property_sync_cursors", { data: null }, { data: null });
    await syncStore.writeCursor("tasks", { change: "42", lastRunAt: "2026-11-01T00:00:00.000Z" });
    expect(calls[0].payloads[0]).toEqual({ resource: "tasks", last_change: "42", last_run_at: "2026-11-01T00:00:00.000Z" });
    await syncStore.writeCursor("tasks", { completedAt: "2026-11-01T00:01:00.000Z", lastError: null, incomplete: false, lastRunAt: "2026-11-01T00:00:00.000Z", success: true });
    expect(calls[1].payloads[0]).toMatchObject({ last_error: null, incomplete: false, last_success_at: "2026-11-01T00:01:00.000Z" });
  });

  it("never lets the sweep call an archived unit gone, since the live list does not return them", async () => {
    script("property_units", { data: null });
    await syncStore.markGone("property_units", "2026-11-01T00:00:00.000Z");
    expect(calls[0].filters).toContainEqual(["eq", "is_archived", false]);
    expect(calls[0].filters).toContainEqual(["lt", "synced_at", "2026-11-01T00:00:00.000Z"]);
  });

  it("marks gone contacts without a filter meant for units", async () => {
    script("property_contacts", { data: null });
    await syncStore.markGone("property_contacts", "2026-11-01T00:00:00.000Z");
    expect(calls[0].filters).not.toContainEqual(["eq", "is_archived", false]);
  });
});

describe("open records", () => {
  it("are read as the lists count them, never one already closed or gone", async () => {
    script("property_tasks", { data: [{ id: "a" }] });
    script("property_jobs", { data: [{ id: "b" }] });
    script("property_inspections", { data: [{ id: "c" }] });
    expect([await openIds("property_tasks"), await openIds("property_jobs"), await openIds("property_inspections")]).toEqual([["a"], ["b"], ["c"]]);
    for (const call of calls) {
      expect(call.filters).toContainEqual(["is", "closed_at", null]);
      expect(call.filters).toContainEqual(["is", "gone_at", null]);
    }
    expect(calls[0].filters).toContainEqual(["neq", "state", "closed"]);
    expect(calls[1].filters).toContainEqual(["in", "state", ["open", "quoted"]]);
    expect(calls[2].filters).toContainEqual(["eq", "state", "booked"]);
  });

  it("are marked gone by an update of the row named, never an upsert, and keep the day they first went", async () => {
    script("property_tasks", { data: null }, { data: null });
    await markRecordsGone("property_tasks", ["a", "b"]);
    expect(calls.map((c) => c.ops[0])).toEqual(["update", "update"]);
    expect(calls.map((c) => c.filters)).toEqual([
      [["eq", "id", "a"], ["is", "gone_at", null]],
      [["eq", "id", "b"], ["is", "gone_at", null]],
    ]);
    expect(calls[0].payloads[0]).toEqual({ gone_at: expect.any(String), changed_at: expect.any(String) });
  });

  it("raise when the mark fails", async () => {
    script("property_jobs", { error: { message: "timeout" } });
    await expect(markRecordsGone("property_jobs", ["a"])).rejects.toThrow("property_jobs gone: timeout");
  });
});

describe("our own counts", () => {
  it("leave out what is archived or gone, and read a tenancy as active only while it is present", async () => {
    script("property_units", { count: 12 }, { count: 2 });
    script("property_tenancies", { count: 9 });
    script("property_contacts", { count: 8 }, { count: 7 });
    expect([await countOurs("units"), await countOurs("vacant"), await countOurs("tenancies"), await countOurs("owners"), await countOurs("tenants")]).toEqual([12, 2, 9, 8, 7]);
    const live = [["is", "gone_at", null], ["eq", "is_archived", false]];
    expect(calls.map((c) => c.filters)).toEqual([
      [...live, ["eq", "is_rental", true]],
      [...live, ["eq", "is_vacant", true]],
      [["eq", "is_active", true], ["eq", "is_present", true]],
      [...live, ["eq", "is_owner", true]],
      [...live, ["eq", "is_tenant", true]],
    ]);
    expect(calls.every((c) => JSON.stringify(c.selectOptions) === JSON.stringify({ count: "exact", head: true }))).toBe(true);
  });

  it("raise rather than answer a failed count with none", async () => {
    script("property_units", { error: { message: "timeout" } });
    await expect(countOurs("units")).rejects.toThrow("timeout");
  });
});
