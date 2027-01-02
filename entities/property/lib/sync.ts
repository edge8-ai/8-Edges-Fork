import { absentIds, changedRows, type StoredHash } from "./compare";
import type { CopyTable, CursorName, HashColumn, PropertySource, Query, Resource, SourceGet, SourceRow, Spec } from "./source";

// One run of the Property sync, with its I/O injected so the cursor rules are tested without mocks.
//
// Every run reads every resource, except a one-time first load already done:
// - delta resources fetch everything after their cursor, sort it by the change counter, and write in
//   batches cut only where the counter changes (a system answers values strictly greater than the
//   cursor, so a cut inside a run of equal values would skip records). The cursor moves after each
//   batch, so a run that stops at the budget resumes where it stopped.
// - resources with no usable cursor are read whole and compared by hash, so a row is written only
//   when it says something new.
// - full resources then mark what the read no longer returned (is_present = false), by comparing ids.
// - balances patch the tenancy rows the tenancy read wrote, never insert one, then clear the arrears
//   of tenancies the read no longer returned.
// - on the weekly sweep, delta resources are read from zero and gone_at is set on rows the system no
//   longer returns, because a feed of changes never reports a deletion.
// - a feed that only reaches back so far (partialFeed) says nothing by leaving a row out, so the
//   sweep leaves it to its cursor. Its history comes once from a search: it only adds rows, because
//   the feed's record is the fuller one, and a later change to an old row arrives through the feed.
// The store is a port: it throws, and each resource catches its own failure. "reconnect" stops the run.

export const BATCH = 500;
const DAY_MS = 86_400_000;
// The budget stops new reads. Records already read are saved if the function has time left: a first
// read can take most of the budget, so a stop exactly at it would drop that read every time.
export const SAVE_GRACE_MS = 45_000;
const BUDGET_REACHED = "budget reached while paging";

export type Cursor = { change: string | null; completedAt: string | null };
export type CursorPatch = {
  change?: string | null;
  completedAt?: string | null;
  lastError?: string | null;
  lastCount?: number;
  incomplete?: boolean;
  lastRunAt: string;
  success?: boolean;
};
/** What a row a whole read no longer returns becomes. */
export type AbsentMark = "absent" | "balance";
/** The sync's I/O. Every method throws on failure. */
export type SyncStore = {
  readCursors(): Promise<Map<CursorName, Cursor>>;
  /** Every row's stored hash, by id: the only read a comparison needs, far smaller than the rows. */
  readHashes(table: CopyTable, column: HashColumn): Promise<Map<string, StoredHash>>;
  upsert(table: CopyTable, rows: SourceRow[]): Promise<void>;
  /** Inserts the rows whose id is new and leaves the others untouched. */
  insertNew(table: CopyTable, rows: SourceRow[]): Promise<void>;
  /** Updates rows known to exist, only in the columns they name. */
  patch(table: CopyTable, rows: SourceRow[]): Promise<void>;
  writeCursor(name: CursorName, patch: CursorPatch): Promise<void>;
  /** Marks the rows these ids name (is_present, or the arrears columns). */
  markAbsent(table: CopyTable, mark: AbsentMark, ids: string[]): Promise<void>;
  /** The weekly sweep: rows of `table` not written since `since` get gone_at. */
  markGone(table: CopyTable, since: string): Promise<void>;
};

export type ResourceReport = {
  resource: Resource;
  fetched: number;
  /** Rows written. */
  written: number;
  /** Rows compared with the stored hash and left alone. */
  unchanged?: number;
  invalid: number;
  done: boolean;
  /** Balances only: balances whose tenancy the sync has not written. */
  unmatched?: number;
  skipped?: string;
  error?: string;
  invalidSamples?: string[];
};

export type SyncReport = {
  dryRun: boolean;
  sweep: boolean;
  resources: ResourceReport[];
  written: number;
  invalid: number;
  incomplete: boolean;
  resourcesDone: number;
  failures: { subject: string; step: string; error: string }[];
};

export type SyncDeps = {
  source: Pick<PropertySource, "name" | "specs" | "dialect">;
  /** Where the agency works. */
  zone: string;
  /** The first day of the agency's records, or null to leave the one-time history of a windowed search unread. */
  historyFrom: string | null;
  now: () => number;
  /** Absolute epoch ms after which no new batch starts. */
  deadline: number;
  dryRun: boolean;
  /** Read delta resources from zero and mark the rows the system no longer returns. */
  sweep: boolean;
  get: SourceGet;
  store: SyncStore;
};

const isoAt = (ms: number) => new Date(ms).toISOString();
const message = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** The change counter of a row as a number of any size: it can pass 2^53. */
const changeOf = (row: SourceRow): bigint | null =>
  typeof row.source_change === "string" || typeof row.source_change === "number" ? BigInt(row.source_change) : null;

/** Rows sorted by their change counter and cut into batches of about `size`, never inside a run of equal counters. */
export function cutBatches(rows: SourceRow[], size = BATCH): SourceRow[][] {
  const key = (r: SourceRow) => changeOf(r) ?? BigInt(0);
  const sorted = [...rows].sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
  const out: SourceRow[][] = [];
  let batch: SourceRow[] = [];
  for (const row of sorted) {
    if (batch.length >= size && key(batch[batch.length - 1]) !== key(row)) {
      out.push(batch);
      batch = [];
    }
    batch.push(row);
  }
  if (batch.length) out.push(batch);
  return out;
}

function lastChange(rows: SourceRow[]): string | null {
  let best: bigint | null = null;
  for (const row of rows) {
    const at = changeOf(row);
    if (at !== null && (best === null || at > best)) best = at;
  }
  return best === null ? null : best.toString();
}

function chunk<T>(rows: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < rows.length; i += size) out.push(rows.slice(i, i + size));
  return out;
}

/** The date ranges that cover `from` to `to` (yyyy-mm-dd), each sharing its first day with the last one's final day. */
export function historyWindows(from: string, to: string, days: number): { from: string; to: string }[] {
  const day = (ms: number) => isoAt(ms).slice(0, 10);
  const end = Date.parse(to);
  const out: { from: string; to: string }[] = [];
  for (let start = Date.parse(from); start < end; start += days * DAY_MS) {
    out.push({ from: day(start), to: day(Math.min(start + days * DAY_MS, end)) });
  }
  return out;
}

/** Reads every page into `into`; says why it stopped early, or null when it read them all. */
async function readPages(path: string, query: Query, into: unknown[], deps: SyncDeps): Promise<string | null> {
  const { pageSize, offset, limit } = deps.source.dialect;
  for (let skip = 0; ; skip += pageSize) {
    const res = await deps.get<unknown[]>(path, { ...query, [offset]: skip, [limit]: pageSize }, { deadline: deps.deadline });
    if (!res.ok) return res.error;
    const page = Array.isArray(res.data) ? res.data : [];
    into.push(...page);
    if (page.length < pageSize) return null;
    if (deps.now() >= deps.deadline) return BUDGET_REACHED;
  }
}

/** Windows share a day, so a record can come twice; one without an id stays, for the mapper to report. */
function uniqueById(records: unknown[], idOf: (record: unknown) => unknown): unknown[] {
  const seen = new Set<unknown>();
  return records.filter((record) => {
    const id = idOf(record);
    if (id === undefined || id === null) return true;
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}

async function fetchAll(spec: Spec, cursor: Cursor | undefined, deps: SyncDeps): Promise<{ ok: true; records: unknown[] } | { ok: false; error: string }> {
  if (spec.mode === "paged") {
    const records: unknown[] = [];
    // A day's overlap, so a record archived as the last read ran is not missed.
    const since = spec.sinceParam && cursor?.completedAt ? { [spec.sinceParam]: isoAt(Date.parse(cursor.completedAt) - DAY_MS).slice(0, 10) } : {};
    const stopped = await readPages(spec.path, since, records, deps);
    return stopped ? { ok: false, error: stopped } : { ok: true, records };
  }
  if (spec.mode === "windowed") {
    if (!spec.window || !deps.historyFrom) return { ok: false, error: `${spec.path} has no dates to read between` };
    const records: unknown[] = [];
    for (const w of historyWindows(deps.historyFrom, isoAt(deps.now()).slice(0, 10), spec.window.days)) {
      if (deps.now() >= deps.deadline) return { ok: false, error: BUDGET_REACHED };
      const stopped = await readPages(spec.path, { [spec.window.from]: w.from, [spec.window.to]: w.to }, records, deps);
      if (stopped) return { ok: false, error: stopped };
    }
    return { ok: true, records: uniqueById(records, deps.source.dialect.idOf) };
  }
  const query: Query = { ...(spec.query ?? {}) };
  if (spec.mode === "delta") query[deps.source.dialect.since] = deps.sweep && !spec.partialFeed ? "0" : (cursor?.change ?? "0");
  const res = await deps.get<unknown[]>(spec.path, query, { deadline: deps.deadline });
  if (!res.ok) return { ok: false, error: res.error };
  if (!Array.isArray(res.data)) return { ok: false, error: `${spec.path} did not return a list` };
  return { ok: true, records: res.data };
}

async function syncOne(spec: Spec, cursor: Cursor | undefined, deps: SyncDeps): Promise<ResourceReport & { reconnect?: boolean }> {
  const report: ResourceReport = { resource: spec.resource, fetched: 0, written: 0, invalid: 0, done: false, ...(spec.mode === "patch" ? { unmatched: 0 } : {}) };
  const startedAt = isoAt(deps.now());
  // Best-effort: a resource that failed says why on its cursor, unless the store is what failed.
  const noteError = async (error: string) => {
    if (deps.dryRun) return;
    await deps.store.writeCursor(spec.resource, { lastError: error.slice(0, 500), lastRunAt: startedAt }).catch(() => undefined);
  };
  const sweeping = deps.sweep && spec.mode === "delta" && !spec.partialFeed;

  const fetched = await fetchAll(spec, cursor, deps);
  if (!fetched.ok) {
    // Out of time is not a failure: the next run reads this first load again.
    if (fetched.error === BUDGET_REACHED) {
      if (!deps.dryRun) await deps.store.writeCursor(spec.resource, { incomplete: true, lastRunAt: startedAt }).catch(() => undefined);
      return report;
    }
    await noteError(fetched.error);
    return { ...report, error: fetched.error, reconnect: fetched.error === "reconnect" };
  }
  report.fetched = fetched.records.length;

  const rows: SourceRow[] = [];
  const samples: string[] = [];
  for (const record of fetched.records) {
    const mapped = spec.map(record, deps.zone);
    if (mapped.ok) rows.push(mapped.row);
    else {
      report.invalid += 1;
      if (samples.length < 3) samples.push(mapped.reason);
    }
  }
  if (samples.length) report.invalidSamples = samples;

  try {
    const stamp = spec.mode === "patch" ? "balance_synced_at" : "synced_at";
    const stored = spec.compare ? await deps.store.readHashes(spec.table, spec.compare) : null;
    const marksAbsent = stored !== null && (spec.mode === "full" || spec.mode === "patch");
    // An empty answer is far likelier a fault than every row gone at once.
    if (marksAbsent && rows.length === 0 && stored.size > 0) throw new Error(`${spec.path} returned nothing`);
    let toWrite = rows;
    if (spec.compare && stored) {
      const compared = changedRows(spec.mode, spec.compare, rows, stored);
      toWrite = compared.toWrite;
      if (compared.unchanged) report.unchanged = compared.unchanged;
      if (spec.mode === "patch") report.unmatched = compared.unmatched;
    }
    const batches = spec.mode === "delta" ? cutBatches(toWrite) : chunk(toWrite, BATCH);
    for (const batch of batches) {
      if (deps.now() >= deps.deadline + SAVE_GRACE_MS) {
        if (!deps.dryRun) await deps.store.writeCursor(spec.resource, { incomplete: true, lastRunAt: startedAt });
        return report;
      }
      report.written += batch.length;
      if (deps.dryRun) continue;
      const at = isoAt(deps.now());
      const stamped = batch.map((r) => ({ ...r, [stamp]: at, changed_at: at }));
      if (spec.mode === "patch") await deps.store.patch(spec.table, stamped);
      else if (spec.insertOnly) await deps.store.insertNew(spec.table, stamped);
      else await deps.store.upsert(spec.table, stamped);
      if (spec.mode === "delta" && !sweeping) {
        const change = lastChange(batch);
        if (change !== null) await deps.store.writeCursor(spec.resource, { change, lastRunAt: startedAt });
      }
    }

    if (!deps.dryRun) {
      if (marksAbsent) {
        const absent = absentIds(spec.mode, rows, stored);
        if (absent.length) await deps.store.markAbsent(spec.table, spec.mode === "patch" ? "balance" : "absent", absent);
      } else if (sweeping) {
        await deps.store.markGone(spec.table, startedAt);
      }
      // The sweep read from zero; its cursor never moves backwards.
      const swept = sweeping ? lastChange(rows) : null;
      await deps.store.writeCursor(spec.resource, {
        ...(swept && (!cursor?.change || BigInt(swept) > BigInt(cursor.change)) ? { change: swept } : {}),
        completedAt: isoAt(deps.now()),
        lastCount: report.written,
        lastError: null,
        incomplete: false,
        lastRunAt: startedAt,
        success: true,
      });
    }
  } catch (err) {
    const error = `store: ${message(err)}`;
    await noteError(error);
    return { ...report, error };
  }
  report.done = true;
  return report;
}

/** Why a resource has nothing to do, or null. The history is a one-time first load; everything else reads on every run. */
function nothingToDo(spec: Spec, cursor: Cursor | undefined, historyFrom: string | null): string | null {
  if (spec.mode === "windowed" && !historyFrom) return "no first day of records is set";
  const oneTime = (spec.mode === "paged" || spec.mode === "windowed") && !spec.sinceParam;
  return oneTime && cursor?.completedAt ? "first load already done" : null;
}

/** One run of the sync. `only` narrows it to those resources, read exactly as a whole run reads them. */
export async function syncSource(deps: SyncDeps, only?: readonly Resource[]): Promise<SyncReport> {
  const report: SyncReport = {
    dryRun: deps.dryRun, sweep: deps.sweep, resources: [], written: 0, invalid: 0, incomplete: false, resourcesDone: 0, failures: [],
  };
  let cursors: Map<CursorName, Cursor>;
  try {
    cursors = await deps.store.readCursors();
  } catch (err) {
    // Without cursors every delta would restart from zero: stop instead.
    report.failures.push({ subject: "cursors", step: "read", error: message(err) });
    return report;
  }
  for (const spec of only ? deps.source.specs.filter((s) => only.includes(s.resource)) : deps.source.specs) {
    const cursor = cursors.get(spec.resource);
    const skipped = nothingToDo(spec, cursor, deps.historyFrom);
    if (skipped) {
      report.resources.push({ resource: spec.resource, fetched: 0, written: 0, invalid: 0, done: true, skipped });
      report.resourcesDone += 1;
      continue;
    }
    if (deps.now() >= deps.deadline) {
      report.incomplete = true;
      report.resources.push({ resource: spec.resource, fetched: 0, written: 0, invalid: 0, done: false, skipped: "budget reached" });
      continue;
    }
    const { reconnect, ...r } = await syncOne(spec, cursor, deps);
    report.resources.push(r);
    report.written += r.written;
    report.invalid += r.invalid;
    if (r.done) report.resourcesDone += 1;
    else if (!r.error) report.incomplete = true;
    if (reconnect) {
      report.failures.push({ subject: deps.source.name, step: "authorise", error: "the login was refused; connect it again" });
      break;
    }
    if (r.error) report.failures.push({ subject: spec.resource, step: "sync", error: r.error });
  }
  return report;
}
