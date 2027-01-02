import { describe, expect, it } from "vitest";
import { propertyMe } from "../adapters/propertyme";
import { records as fixtures } from "../adapters/propertyme/__fixtures__/records";
import { rowHash, type StoredHash } from "./compare";
import type { CursorName, Fetched, HashColumn, Query, SourceGet } from "./source";
import { cutBatches, historyWindows, SAVE_GRACE_MS, syncSource, type AbsentMark, type Cursor, type CursorPatch, type SyncDeps, type SyncStore } from "./sync";

// The cursor rules with injected I/O, on a real adapter's list of what to read: no database, no fetch.

const HISTORY_START = "2024-10-01";

type Calls = { path: string; query: Query }[];

class MemoryStore implements SyncStore {
  cursors = new Map<CursorName, Cursor & { lastError?: string | null; incomplete?: boolean }>();
  tables = new Map<string, Map<string, Record<string, unknown>>>();
  absences: { table: string; mark: AbsentMark; ids: string[] }[] = [];
  gone: string[] = [];
  failUpsertAfter = Infinity;
  upserts = 0;
  async readCursors() {
    return new Map([...this.cursors].map(([k, v]) => [k, { change: v.change, completedAt: v.completedAt }]));
  }
  async readHashes(table: string, column: HashColumn) {
    const out = new Map<string, StoredHash>();
    for (const [id, r] of this.tables.get(table) ?? []) out.set(id, { hash: (r[column] as string | undefined) ?? null, present: r.is_present !== false });
    return out;
  }
  async upsert(table: string, rows: Record<string, unknown>[]) {
    if (this.upserts >= this.failUpsertAfter) throw new Error("statement timeout");
    this.upserts += 1;
    const t = this.tables.get(table) ?? new Map();
    for (const r of rows) t.set(r.id as string, { ...(t.get(r.id as string) ?? {}), ...r });
    this.tables.set(table, t);
  }
  async insertNew(table: string, rows: Record<string, unknown>[]) {
    const t = this.tables.get(table) ?? new Map();
    for (const r of rows) if (!t.has(r.id as string)) t.set(r.id as string, r);
    this.tables.set(table, t);
  }
  async patch(table: string, rows: (Record<string, unknown> & { id: string })[]) {
    const t = this.tables.get(table) ?? new Map();
    for (const r of rows) t.set(r.id, { ...t.get(r.id), ...r });
    this.tables.set(table, t);
  }
  async writeCursor(name: CursorName, patch: CursorPatch) {
    const c = this.cursors.get(name) ?? { change: null, completedAt: null };
    this.cursors.set(name, {
      ...c,
      ...(patch.change !== undefined ? { change: patch.change } : {}),
      ...(patch.completedAt !== undefined ? { completedAt: patch.completedAt } : {}),
      ...(patch.lastError !== undefined ? { lastError: patch.lastError } : {}),
      ...(patch.incomplete !== undefined ? { incomplete: patch.incomplete } : {}),
    });
  }
  async markAbsent(table: string, mark: AbsentMark, ids: string[]) {
    this.absences.push({ table, mark, ids });
    const t = this.tables.get(table);
    for (const id of ids) t?.set(id, { ...t.get(id), ...(mark === "absent" ? { is_present: false } : { arrears_amount: null, balance_hash: null }) });
  }
  async markGone(table: string) {
    this.gone.push(table);
  }
}

const BY_PATH: Record<string, unknown> = {
  "/v1/members": fixtures.members,
  "/v1/contacts": fixtures.contacts,
  "/v1/lots": fixtures.lots,
  "/v1/lots/archived": fixtures.lots_archived,
  "/v1/tenancies": fixtures.tenancies,
  "/v1/tenancies/balances": fixtures.balances,
  "/v1/inspections": fixtures.inspections,
  "/v2/jobtasks": fixtures.jobtasks,
  "/v1/tasks": fixtures.tasks,
};

function fakeGet(calls: Calls, override: Partial<Record<string, Fetched<unknown>>> = {}): SourceGet {
  return (async (path: string, query: Query) => {
    calls.push({ path, query });
    if (override[path]) return override[path];
    return { ok: true, data: BY_PATH[path] ?? [] };
  }) as SourceGet;
}

function deps(store: SyncStore, get: SourceGet, over: Partial<SyncDeps> = {}): SyncDeps {
  let t = Date.parse("2026-10-13T18:00:05Z");
  return {
    source: propertyMe,
    zone: "Pacific/Auckland",
    historyFrom: HISTORY_START,
    now: () => (t += 10),
    deadline: Date.parse("2026-10-13T18:04:00Z"),
    dryRun: false,
    sweep: false,
    get,
    store,
    ...over,
  };
}

describe("cutBatches", () => {
  it("never cuts inside a run of equal counters", () => {
    const rows = [5, 1, 2, 2, 2, 3, 4, 4].map((n, i) => ({ id: `r${i}`, source_change: String(n) }));
    const batches = cutBatches(rows, 2);
    expect(batches.map((b) => b.map((r) => r.source_change))).toEqual([["1", "2", "2", "2"], ["3", "4", "4"], ["5"]]);
  });

  it("sorts by BigInt, not by string or float", () => {
    const rows = [{ id: "a", source_change: "9007199254740995" }, { id: "b", source_change: "9007199254740993" }, { id: "c", source_change: "10" }];
    expect(cutBatches(rows, 10)[0].map((r) => r.id)).toEqual(["c", "b", "a"]);
  });
});

describe("syncSource", () => {
  it("reads every resource in order, writes what maps and counts the rest", async () => {
    const store = new MemoryStore();
    const calls: Calls = [];
    const r = await syncSource(deps(store, fakeGet(calls)));
    expect([...new Set(calls.map((c) => c.path))]).toEqual([
      "/v1/members", "/v1/contacts", "/v1/lots/archived", "/v1/lots", "/v1/tenancies",
      "/v1/tenancies/balances", "/v1/inspections", "/v2/jobtasks", "/v1/tasks",
      "/v1/inspections/search", "/v2/jobtasks/search",
    ]);
    expect(calls[1].query).toEqual({ IncludeArchived: true, Timestamp: "0" });
    expect(calls[2].query).toEqual({ Offset: 0, Limit: 100 });
    expect(r).toMatchObject({ invalid: 1, incomplete: false, resourcesDone: 11, failures: [] });
    expect(r.resources.find((x) => x.resource === "balances")).toMatchObject({ written: 1, unmatched: 0 });
    expect(store.tables.get("property_contacts")?.size).toBe(4);
    expect(store.cursors.get("contacts")?.change).toBe("9007199254740997");
    // Balances patch the tenancy row, and what the tenancy said survives.
    expect(store.tables.get("property_tenancies")?.get("ten-1")).toMatchObject({ rent_amount: 610.5, arrears_amount: 240.25 });
    // Nothing was stored before this read, so nothing has gone missing from it.
    expect(store.absences).toEqual([]);
  });

  it("reads every resource on every run, from its cursor, however recently it finished", async () => {
    const store = new MemoryStore();
    store.cursors.set("members", { change: null, completedAt: "2026-10-13T18:00:01.000Z" });
    store.cursors.set("contacts", { change: "9007199254740993", completedAt: "2026-10-13T18:00:01.000Z" });
    store.cursors.set("tenancies", { change: null, completedAt: "2026-10-13T18:00:01.000Z" });
    const calls: Calls = [];
    const r = await syncSource(deps(store, fakeGet(calls)));
    expect(calls.map((c) => c.path)).toEqual(expect.arrayContaining(["/v1/members", "/v1/contacts", "/v1/tenancies"]));
    expect(calls.find((c) => c.path === "/v1/contacts")?.query.Timestamp).toBe("9007199254740993");
    expect(r.resources.find((x) => x.resource === "members")?.skipped).toBeUndefined();
  });

  it("stops at the budget between batches and the next run continues after the last written batch", async () => {
    const many = Array.from({ length: 1200 }, (_, i) => ({ Id: `c${i}`, Timestamp: String(1000 + i) }));
    const get = fakeGet([], { "/v1/contacts": { ok: true, data: many } });
    // The clock reads "past the deadline" once two batches have been written:
    // members (one batch) and the first 500 contacts.
    const store = new MemoryStore();
    const r3 = await syncSource(deps(store, get, { now: () => store.upserts >= 2 ? 999 + SAVE_GRACE_MS : 0, deadline: 999 }));
    expect(r3.incomplete).toBe(true);
    expect(store.cursors.get("contacts")?.change).toBe(String(1000 + 499));
    expect(store.cursors.get("contacts")?.completedAt).toBeNull();

    // The next run picks up from the cursor.
    const calls: Calls = [];
    const after = many.filter((c) => BigInt(c.Timestamp) > BigInt(1499));
    await syncSource(deps(store, fakeGet(calls, { "/v1/contacts": { ok: true, data: after } })));
    expect(calls.find((c) => c.path === "/v1/contacts")?.query.Timestamp).toBe("1499");
    expect(store.tables.get("property_contacts")?.size).toBe(1200);
  });

  it("writes nothing on a dry run", async () => {
    const store = new MemoryStore();
    const r = await syncSource(deps(store, fakeGet([]), { dryRun: true }));
    expect(store.upserts).toBe(0);
    expect(store.cursors.size).toBe(0);
    expect(store.absences).toEqual([]);
    expect(store.gone).toEqual([]);
    expect(r.written).toBeGreaterThan(0);
    expect(r.dryRun).toBe(true);
  });

  it("names a failing resource once and carries on with the next", async () => {
    const store = new MemoryStore();
    const r = await syncSource(deps(store, fakeGet([], { "/v1/lots": { ok: false, error: "HTTP 503 from /v1/lots", status: 503, retryable: true } })));
    expect(r.failures).toEqual([{ subject: "units", step: "sync", error: "HTTP 503 from /v1/lots" }]);
    expect(r.resources.find((x) => x.resource === "tasks")?.done).toBe(true);
    expect(store.cursors.get("units")?.lastError).toBe("HTTP 503 from /v1/lots");
  });

  it("stops the whole run when the login is refused", async () => {
    const calls: Calls = [];
    const r = await syncSource(deps(new MemoryStore(), fakeGet(calls, { "/v1/members": { ok: false, error: "reconnect", status: 401, retryable: false } })));
    expect(calls).toHaveLength(1);
    expect(r.failures).toEqual([expect.objectContaining({ subject: "PropertyMe", step: "authorise" })]);
  });

  it("reports an upsert error as the resource's failure without moving its cursor", async () => {
    const store = new MemoryStore();
    store.failUpsertAfter = 1; // members succeed, contacts fail
    const r = await syncSource(deps(store, fakeGet([])));
    expect(r.failures[0]).toMatchObject({ subject: "contacts", error: "store: statement timeout" });
    expect(store.cursors.get("contacts")?.lastError).toBe("store: statement timeout");
    expect(store.cursors.get("contacts")?.change ?? null).toBeNull();
  });

  it("on the weekly sweep, reads contacts and units from 0 and marks what the system no longer returns", async () => {
    const store = new MemoryStore();
    // The sweep reads it again from 0, whatever its cursor says.
    store.cursors.set("contacts", { change: "9007199254740993", completedAt: "2026-10-12T18:00:30.000Z" });
    const calls: Calls = [];
    await syncSource(deps(store, fakeGet(calls), { sweep: true }));
    expect(calls.find((c) => c.path === "/v1/contacts")?.query.Timestamp).toBe("0");
    expect(store.gone).toEqual(["property_contacts", "property_units"]);
    // The cursor never moves backwards.
    expect(BigInt(store.cursors.get("contacts")?.change ?? "0")).toBeGreaterThanOrEqual(BigInt("9007199254740993"));
  });

  it("on the weekly sweep, leaves the feeds that drop old rows to their cursors and never calls a missing row gone", async () => {
    const store = new MemoryStore();
    store.cursors.set("jobs", { change: "500", completedAt: "2026-10-12T18:00:30.000Z" });
    store.cursors.set("tasks", { change: "700", completedAt: "2026-10-12T18:00:30.000Z" });
    const calls: Calls = [];
    const newer = { Id: "job-new", Timestamp: "600" };
    await syncSource(deps(store, fakeGet(calls, { "/v2/jobtasks": { ok: true, data: [newer] } }), { sweep: true }));
    expect(calls.find((c) => c.path === "/v2/jobtasks")?.query.Timestamp).toBe("500");
    expect(calls.find((c) => c.path === "/v1/tasks")?.query.Timestamp).toBe("700");
    expect(store.cursors.get("jobs")?.change).toBe("600");
    for (const table of ["property_inspections", "property_jobs", "property_tasks"]) {
      expect(store.gone).not.toContain(table);
    }
  });

  it("saves what a slow read brought back after the budget, while the function still has time", async () => {
    const store = new MemoryStore();
    let clock = 0;
    const get = (async (path: string) => {
      if (path === "/v1/members") clock = 1000; // The read ends a little past the deadline of 999.
      return { ok: true, data: path === "/v1/members" ? fixtures.members : [] };
    }) as unknown as SourceGet;
    const r = await syncSource(deps(store, get, { now: () => clock, deadline: 999 }));
    expect(r.resources.find((x) => x.resource === "members")?.done).toBe(true);
    expect(store.tables.get("property_members")?.size).toBeGreaterThan(0);
    // The budget still stops the next read.
    expect(r.resources.find((x) => x.resource === "contacts")?.skipped).toBe("budget reached");
    expect(r.incomplete).toBe(true);
  });

  describe("the history first load", () => {
    it("cuts the dates into ranges of ten days at most, each sharing a day with the next", () => {
      expect(historyWindows("2024-10-01", "2024-10-25", 10)).toEqual([
        { from: "2024-10-01", to: "2024-10-11" },
        { from: "2024-10-11", to: "2024-10-21" },
        { from: "2024-10-21", to: "2024-10-25" },
      ]);
      expect(historyWindows("2024-10-01", "2024-10-11", 10)).toEqual([{ from: "2024-10-01", to: "2024-10-11" }]);
      expect(historyWindows("2026-10-13", "2026-10-13", 10)).toEqual([]);
    });

    it("reads every job window from the start to today, and never a future date", async () => {
      const store = new MemoryStore();
      const calls: Calls = [];
      const r = await syncSource(deps(store, fakeGet(calls)));
      const jobs = calls.filter((c) => c.path === "/v2/jobtasks/search");
      expect(jobs[0].query).toEqual({ DateCreatedMin: HISTORY_START, DateCreatedMax: "2024-10-11", Offset: 0, Limit: 100 });
      expect(jobs[jobs.length - 1].query.DateCreatedMax).toBe("2026-10-13");
      expect(r.resources.find((x) => x.resource === "jobs_history")?.done).toBe(true);
    });

    it("reads every page of a window", async () => {
      const store = new MemoryStore();
      const calls: Calls = [];
      const full = Array.from({ length: 100 }, (_, i) => ({ Id: `job-${i}` }));
      const get = (async (path: string, query: Query) => {
        calls.push({ path, query });
        return { ok: true, data: path === "/v2/jobtasks/search" && query.DateCreatedMin === HISTORY_START && query.Offset === 0 ? full : [] };
      }) as unknown as SourceGet;
      await syncSource(deps(store, get));
      const jobs = calls.filter((c) => c.path === "/v2/jobtasks/search");
      expect(jobs[1].query).toEqual({ DateCreatedMin: HISTORY_START, DateCreatedMax: "2024-10-11", Offset: 100, Limit: 100 });
      expect(jobs[2].query.DateCreatedMin).toBe("2024-10-11");
      expect(store.tables.get("property_jobs")?.size).toBe(100);
    });

    it("counts a job that two windows return once", async () => {
      const store = new MemoryStore();
      const same = { ok: true as const, data: [{ Id: "job-1" }] };
      const r = await syncSource(deps(store, fakeGet([], { "/v2/jobtasks/search": same })));
      expect(r.resources.find((x) => x.resource === "jobs_history")).toMatchObject({ fetched: 1, written: 1 });
    });

    it("adds what it does not have and leaves a row the feed wrote alone", async () => {
      const store = new MemoryStore();
      store.tables.set("property_inspections", new Map([["insp-1", { id: "insp-1", state: "booked", source_change: "5" }]]));
      const data = [{ Id: "insp-1", Status: "Closed" }, { Id: "insp-old", Status: "Closed" }];
      await syncSource(deps(store, fakeGet([], {
        "/v1/inspections": { ok: true, data: [] },
        "/v1/inspections/search": { ok: true, data },
      })));
      const rows = store.tables.get("property_inspections");
      expect(rows?.get("insp-1")).toMatchObject({ state: "booked", source_change: "5" });
      expect(rows?.get("insp-old")).toMatchObject({ state: "closed", source_change: null });
    });

    it("runs once: a later run skips it", async () => {
      const store = new MemoryStore();
      store.cursors.set("inspections_history", { change: null, completedAt: "2026-10-01T18:00:00.000Z" });
      store.cursors.set("jobs_history", { change: null, completedAt: "2026-10-01T18:00:00.000Z" });
      const calls: Calls = [];
      const r = await syncSource(deps(store, fakeGet(calls)));
      expect(calls.map((c) => c.path)).not.toContain("/v1/inspections/search");
      expect(calls.map((c) => c.path)).not.toContain("/v2/jobtasks/search");
      expect(r.resources.find((x) => x.resource === "jobs_history")?.skipped).toBe("first load already done");
    });

    it("is left unread until the agency has said when its records begin", async () => {
      const calls: Calls = [];
      const r = await syncSource(deps(new MemoryStore(), fakeGet(calls), { historyFrom: null }));
      expect(calls.map((c) => c.path)).not.toContain("/v2/jobtasks/search");
      expect(r.resources.find((x) => x.resource === "jobs_history")).toMatchObject({ done: true, skipped: "no first day of records is set" });
      expect(r.failures).toEqual([]);
    });

    it("running out of time is not a failure, and the next run reads it again", async () => {
      const store = new MemoryStore();
      let clock = 0;
      const full = Array.from({ length: 100 }, (_, i) => ({ Id: `insp-${i}` }));
      const get = (async (path: string) => {
        if (path !== "/v1/inspections/search") return { ok: true, data: [] };
        clock = 1000;
        return { ok: true, data: full };
      }) as unknown as SourceGet;
      const r = await syncSource(deps(store, get, { now: () => clock, deadline: 999 }));
      expect(r.failures).toEqual([]);
      expect(r.incomplete).toBe(true);
      expect(store.cursors.get("inspections_history")).toMatchObject({ completedAt: null, incomplete: true });
    });
  });

  it("patches balances onto tenancies it has, and counts, never inserts, one it has not", async () => {
    const store = new MemoryStore();
    const stray = { Id: "ten-unknown", ArrearsDays: 9, TotalArrears: 10 };
    const r = await syncSource(deps(store, fakeGet([], { "/v1/tenancies/balances": { ok: true, data: [...fixtures.balances, stray] } })));
    expect(r.resources.find((x) => x.resource === "balances")).toMatchObject({ written: 1, unmatched: 1, done: true });
    expect(store.tables.get("property_tenancies")?.has("ten-unknown")).toBe(false);
    // The tenancy read's columns survive the patch.
    expect(store.tables.get("property_tenancies")?.get("ten-1")).toMatchObject({ unit_id: "lot-1", contact_id: "con-tenant-1", arrears_amount: 240.25 });
  });

  it("narrowed to some resources, reads only those", async () => {
    const calls: Calls = [];
    const r = await syncSource(deps(new MemoryStore(), fakeGet(calls)), ["tasks"]);
    expect(calls.map((c) => c.path)).toEqual(["/v1/tasks"]);
    expect(r.resourcesDone).toBe(1);
  });

  it("stops before any read when the cursors cannot be read", async () => {
    const store = new MemoryStore();
    store.readCursors = async () => { throw new Error("read failed: the cursors: timeout"); };
    const calls: Calls = [];
    const r = await syncSource(deps(store, fakeGet(calls)));
    expect(calls).toEqual([]);
    expect(r.failures).toEqual([{ subject: "cursors", step: "read", error: "read failed: the cursors: timeout" }]);
  });

  describe("writing only what changed", () => {
    const { tenancies, balances } = fixtures;
    const answering = (ten: unknown[], bal: unknown[]) => ({
      "/v1/tenancies": { ok: true as const, data: ten },
      "/v1/tenancies/balances": { ok: true as const, data: bal },
    });
    const report = (r: Awaited<ReturnType<typeof syncSource>>, resource: string) => r.resources.find((x) => x.resource === resource);

    it("a second read of the same records writes none of the resources it compares", async () => {
      const store = new MemoryStore();
      await syncSource(deps(store, fakeGet([])));
      const r = await syncSource(deps(store, fakeGet([])));
      for (const resource of ["members", "tenancies", "balances", "inspections"]) {
        expect(report(r, resource)?.written, resource).toBe(0);
        expect(report(r, resource)?.unchanged, resource).toBeGreaterThan(0);
        expect(report(r, resource)?.done, resource).toBe(true);
      }
    });

    it("a record that changed is the only one written, and says when", async () => {
      const store = new MemoryStore();
      const other = { Id: "ten-other", RentAmount: 400 };
      await syncSource(deps(store, fakeGet([], answering([...tenancies, other], balances))));
      const before = store.tables.get("property_tenancies")?.get("ten-other")?.content_hash;
      const r = await syncSource(deps(store, fakeGet([], answering([...tenancies, { ...other, RentAmount: 450 }], balances))));
      expect(report(r, "tenancies")).toMatchObject({ written: 1, unchanged: tenancies.length });
      const row = store.tables.get("property_tenancies")?.get("ten-other");
      expect(row?.rent_amount).toBe(450);
      expect(row?.content_hash).not.toBe(before);
      expect(row?.changed_at).toEqual(expect.any(String));
    });

    it("compares a balance on its own hash, so a tenancy's change does not rewrite it", async () => {
      const store = new MemoryStore();
      await syncSource(deps(store, fakeGet([], answering(tenancies, balances))));
      const changed = tenancies.map((t) => ({ ...t, RentAmount: 1 }));
      const r = await syncSource(deps(store, fakeGet([], answering(changed, balances))));
      expect(report(r, "tenancies")?.written).toBe(tenancies.length);
      expect(report(r, "balances")?.written).toBe(0);
    });

    it("marks a row a whole read stopped returning, once, and clears the mark when it comes back", async () => {
      const store = new MemoryStore();
      const extra = { Id: "ten-gone" };
      const extraBalance = { Id: "ten-gone", TotalArrears: 5 };
      await syncSource(deps(store, fakeGet([], answering([...tenancies, extra], [...balances, extraBalance]))));

      await syncSource(deps(store, fakeGet([], answering(tenancies, balances))));
      expect(store.absences).toEqual([
        { table: "property_tenancies", mark: "absent", ids: ["ten-gone"] },
        { table: "property_tenancies", mark: "balance", ids: ["ten-gone"] },
      ]);
      expect(store.tables.get("property_tenancies")?.get("ten-gone")).toMatchObject({ is_present: false, arrears_amount: null });

      await syncSource(deps(store, fakeGet([], answering(tenancies, balances))));
      expect(store.absences).toHaveLength(2);

      const back = await syncSource(deps(store, fakeGet([], answering([...tenancies, extra], [...balances, extraBalance]))));
      expect(report(back, "tenancies")?.written).toBe(1);
      expect(report(back, "balances")?.written).toBe(1);
      expect(store.tables.get("property_tenancies")?.get("ten-gone")).toMatchObject({ is_present: true, arrears_amount: 5 });
    });

    it("never reads an empty answer as every row gone", async () => {
      const store = new MemoryStore();
      await syncSource(deps(store, fakeGet([], answering(tenancies, balances))));
      const r = await syncSource(deps(store, fakeGet([], answering([], balances))));
      expect(r.failures).toEqual([{ subject: "tenancies", step: "sync", error: "store: /v1/tenancies returned nothing" }]);
      expect(store.absences).toEqual([]);
    });

    it("reads archived units again from a day before its last read, and in full the first time", async () => {
      const store = new MemoryStore();
      const first: Calls = [];
      await syncSource(deps(store, fakeGet(first)));
      expect(first.find((c) => c.path === "/v1/lots/archived")?.query).toEqual({ Offset: 0, Limit: 100 });

      store.cursors.set("units_archived", { change: null, completedAt: "2026-10-10T18:00:00.000Z" });
      const later: Calls = [];
      await syncSource(deps(store, fakeGet(later)));
      expect(later.find((c) => c.path === "/v1/lots/archived")?.query).toEqual({ ArchivedSince: "2026-10-09", Offset: 0, Limit: 100 });
    });

    it("hashes what a row says, so another key or value is another hash", () => {
      expect(rowHash({ id: "a", said: { x: 1 } })).toBe(rowHash({ id: "a", said: { x: 1 } }));
      expect(rowHash({ id: "a", said: { x: 1 } })).not.toBe(rowHash({ id: "a", said: { x: 2 } }));
    });
  });
});
