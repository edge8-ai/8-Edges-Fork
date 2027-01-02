import { describe, expect, it } from "vitest";
import { RowBusy, TRIES, rowsIn, seenOf, type CourseRow } from "./rows";
import { memoryTable } from "./rows-in-memory";

const row = (over: Partial<CourseRow> = {}): CourseRow => ({ slug: "kite-repair", published: null, version: 0, published_at: null, published_by: null, draft: null, draft_at: null, draft_by: null, ...over });
const at = (n: number) => `2026-03-04T05:00:0${n}.000Z`;

describe("rows in a shared table", () => {
  it("adds a row, changes it and removes it", async () => {
    const table = memoryTable();
    const rows = rowsIn(table);
    expect(await rows.changeStoredRow("kite-repair", (r) => (expect(r).toBeNull(), row({ draft_at: at(1) })))).toEqual(row({ draft_at: at(1) }));
    expect(await rows.changeStoredRow("kite-repair", (r) => ({ ...r!, version: 1, draft_at: null }))).toEqual(row({ version: 1 }));
    expect(await rows.readStoredRows()).toEqual([row({ version: 1 })]);
    expect(await rows.changeStoredRow("kite-repair", () => null)).toBeNull();
    expect(await rows.readStoredRows()).toEqual([]);
  });

  it("writes nothing when there is no row and none is wanted, or when the change throws", async () => {
    const table = memoryTable([row({ draft_at: at(1) })]);
    const rows = rowsIn(table);
    expect(await rows.changeStoredRow("other", () => null)).toBeNull();
    await expect(
      rows.changeStoredRow("kite-repair", () => {
        throw new Error("not this one");
      }),
    ).rejects.toThrow("not this one");
    expect(table.writes()).toBe(0);
    expect(await rows.readStoredRows()).toEqual([row({ draft_at: at(1) })]);
  });

  it("works the change out again on the other writer's row when one got in first", async () => {
    const table = memoryTable([row({ draft_at: at(1), draft_by: "ann" })]);
    const rows = rowsIn(table);
    // Between this change's read and its write, someone else saves a draft.
    table.beforeNextWrite(async () => {
      const stored = (await table.one("kite-repair"))!;
      expect(await table.put({ ...stored, draft_at: at(2), draft_by: "bo" }, seenOf(stored))).toBe(true);
    });
    const seen: (string | null)[] = [];
    const kept = await rows.changeStoredRow("kite-repair", (r) => (seen.push(r!.draft_by), { ...r!, version: r!.version + 1, draft_at: null }));
    expect(seen).toEqual(["ann", "bo"]);
    expect(kept).toEqual(row({ version: 1, draft_by: "bo" }));
    expect(await rows.readStoredRows()).toEqual([kept]);
  });

  it("does not write over a row that appeared, or act on one that went, in between", async () => {
    const table = memoryTable();
    const rows = rowsIn(table);
    table.beforeNextWrite(async () => void (await table.add(row({ draft_at: at(1), draft_by: "bo" }))));
    const kept = await rows.changeStoredRow("kite-repair", (r) => ({ ...(r ?? row()), draft_at: at(2), draft_by: r ? r.draft_by : "ann" }));
    expect(kept).toEqual(row({ draft_at: at(2), draft_by: "bo" }));

    table.beforeNextWrite(async () => void (await table.drop("kite-repair", seenOf(kept!))));
    expect(await rows.changeStoredRow("kite-repair", (r) => (r ? { ...r, draft_at: at(3) } : null))).toBeNull();
    expect(await rows.readStoredRows()).toEqual([]);
  });

  it("loses none of three changes made at once", async () => {
    const table = memoryTable([row()]);
    const rows = rowsIn(table);
    const kept = await Promise.all([1, 2, 3].map(() => rows.changeStoredRow("kite-repair", (r) => ({ ...r!, version: r!.version + 1 }))));
    expect(kept.map((r) => r!.version).sort()).toEqual([1, 2, 3]);
    expect((await rows.readStoredRows())[0].version).toBe(3);
  });

  it("gives up, having written nothing, when the row keeps changing", async () => {
    const table = memoryTable([row()]);
    const rows = rowsIn(table);
    let n = 0;
    const meddle = async () => {
      const stored = (await table.one("kite-repair"))!;
      await table.put({ ...stored, draft_at: at(++n) }, seenOf(stored));
      table.beforeNextWrite(meddle);
    };
    table.beforeNextWrite(meddle);
    await expect(rows.changeStoredRow("kite-repair", (r) => ({ ...r!, draft_by: "ann" }))).rejects.toBeInstanceOf(RowBusy);
    expect(n).toBe(TRIES);
    expect((await rows.readStoredRows())[0].draft_by).toBeNull();
  });
});
