import type { StoredHash } from "@/entities/property/lib/compare";
import type { CopyTable, CursorName, HashColumn, Measure, OpenTable, SourceRow } from "@/entities/property/lib/source";
import type { AbsentMark, Cursor, SyncStore } from "@/entities/property/lib/sync";
import { mustCount, mustPages, mustRows } from "@/kernel/data/read";
import { mustWrite, propertyDb } from "./db";

// The sync's store. A port: every method throws on failure. Each call is one request, small enough
// to finish inside the database's statement timeout: the sync hands it batches of 500.

// Each table named literally: check:table-ownership reads the name at the call, so a runtime
// `from(table)` would hide which table is written.
const TABLE: Record<CopyTable, () => ReturnType<typeof propertyDb.from>> = {
  property_members: () => propertyDb.from("property_members"),
  property_contacts: () => propertyDb.from("property_contacts"),
  property_units: () => propertyDb.from("property_units"),
  property_tenancies: () => propertyDb.from("property_tenancies"),
  property_inspections: () => propertyDb.from("property_inspections"),
  property_jobs: () => propertyDb.from("property_jobs"),
  property_tasks: () => propertyDb.from("property_tasks"),
};

const ABSENT: Record<AbsentMark, Record<string, unknown>> = {
  // A whole read that no longer returns an id: the row stays, flagged.
  absent: { is_present: false },
  // A tenancy the balances read no longer returns owes nothing. Its hash goes too, so a later balance writes.
  balance: { arrears_days: null, arrears_amount: null, balance_hash: null },
};

const ROWS_AT_ONCE = 500;
/** PostgREST answers at most 1,000 rows a request. */
const HASH_PAGE = 1000;
/** The tables a whole read keeps a presence flag on. */
const HAS_PRESENCE: ReadonlySet<CopyTable> = new Set<CopyTable>(["property_members", "property_tenancies"]);

export const syncStore: SyncStore = {
  async readCursors() {
    // ::text: PostgREST sends a bigint as a JSON number, which rounds past 2^53.
    const rows = mustRows(
      await propertyDb.from("property_sync_cursors").select("resource, last_change::text, completed_at"),
      "[property] the sync's cursors",
    ) as unknown as { resource: string; last_change: string | null; completed_at: string | null }[];
    return new Map<CursorName, Cursor>(rows.map((r) => [r.resource as CursorName, { change: r.last_change, completedAt: r.completed_at }]));
  },

  async readHashes(table, column: HashColumn) {
    const out = new Map<string, StoredHash>();
    const columns = `id, ${column}${HAS_PRESENCE.has(table) ? ", is_present" : ""}`;
    for (let after: string | null = null; ; ) {
      let page = TABLE[table]().select(columns);
      if (after !== null) page = page.gt("id", after);
      // Only rows the feed has returned hold a hash. One of the history's that the feed returns later is written once either way.
      if (table === "property_inspections") page = page.not("source_change", "is", null);
      const rows = mustRows(await page.order("id").limit(HASH_PAGE), `[property] ${table} hashes`) as unknown as ({ id: string; is_present?: boolean } & Partial<Record<HashColumn, string | null>>)[];
      for (const r of rows) out.set(r.id, { hash: r[column] ?? null, present: r.is_present !== false });
      if (rows.length < HASH_PAGE) return out;
      after = rows[rows.length - 1].id;
    }
  },

  async upsert(table, rows) {
    mustWrite(await TABLE[table]().upsert(rows, { onConflict: "id" }), `${table} upsert`);
  },

  async insertNew(table, rows) {
    mustWrite(await TABLE[table]().upsert(rows, { onConflict: "id", ignoreDuplicates: true }), `${table} insert`);
  },

  async patch(table, rows) {
    // An upsert of rows that all exist only updates the columns it names.
    mustWrite(await TABLE[table]().upsert(rows, { onConflict: "id" }), `${table} patch`);
  },

  async writeCursor(name, patch) {
    const row: Record<string, unknown> = { resource: name, last_run_at: patch.lastRunAt };
    if (patch.change !== undefined) row.last_change = patch.change;
    if (patch.completedAt !== undefined) row.completed_at = patch.completedAt;
    if (patch.lastError !== undefined) row.last_error = patch.lastError;
    if (patch.lastCount !== undefined) row.last_count = patch.lastCount;
    if (patch.incomplete !== undefined) row.incomplete = patch.incomplete;
    if (patch.success) row.last_success_at = patch.completedAt ?? patch.lastRunAt;
    mustWrite(await propertyDb.from("property_sync_cursors").upsert(row, { onConflict: "resource" }), "a cursor");
  },

  async markAbsent(table, mark, ids) {
    const at = new Date().toISOString();
    // Upserted by id, as a patch is: the ids travel in the body, where a filter would put them in the URL.
    const rows: SourceRow[] = ids.map((id) => ({ id, ...ABSENT[mark], changed_at: at }));
    for (let i = 0; i < rows.length; i += ROWS_AT_ONCE) {
      mustWrite(await TABLE[table]().upsert(rows.slice(i, i + ROWS_AT_ONCE), { onConflict: "id" }), `${table} mark ${mark}`);
    }
  },

  async markGone(table, since) {
    let q = TABLE[table]().update({ gone_at: new Date().toISOString() }).lt("synced_at", since).is("gone_at", null);
    // Archived units come from their own read and the live list never returns them: missing from it, they are not gone.
    if (table === "property_units") q = q.eq("is_archived", false);
    mustWrite(await q, `${table} mark gone`);
  },
};

/** The ids of a table's open rows, open as the lists count it (property_items). */
export async function openIds(table: OpenTable): Promise<string[]> {
  const rows = await mustPages<{ id: string }>(`[property] ${table} open`, (from, to) => {
    const open = TABLE[table]().select("id").is("closed_at", null).is("gone_at", null);
    const scoped = table === "property_tasks" ? open.neq("state", "closed") : table === "property_jobs" ? open.in("state", ["open", "quoted"]) : open.eq("state", "booked");
    return scoped.order("id").range(from, to);
  });
  return rows.map((r) => r.id);
}

/**
 * Marks open records the system no longer has, leaving any already gone. An update, never an upsert:
 * these tables require a state, and an upsert is checked as a whole new row before it finds the old one.
 */
export async function markRecordsGone(table: OpenTable, ids: string[]): Promise<void> {
  const at = new Date().toISOString();
  for (const id of ids) mustWrite(await TABLE[table]().update({ gone_at: at, changed_at: at }).eq("id", id).is("gone_at", null), `${table} gone`);
}

/** Our own counts for the reconciliation. Throws on a failed count. */
export async function countOurs(measure: Measure): Promise<number> {
  const count = (q: PromiseLike<{ count: number | null; error: { message: string } | null }>) => q.then((r) => mustCount(r, `[property] ${measure}`));
  const live = (table: "property_units" | "property_contacts") => TABLE[table]().select("id", { count: "exact", head: true }).is("gone_at", null).eq("is_archived", false);
  switch (measure) {
    case "units":
      return count(live("property_units").eq("is_rental", true));
    case "vacant":
      return count(live("property_units").eq("is_vacant", true));
    case "tenancies":
      return count(TABLE.property_tenancies().select("id", { count: "exact", head: true }).eq("is_active", true).eq("is_present", true));
    case "owners":
      return count(live("property_contacts").eq("is_owner", true));
    case "tenants":
      return count(live("property_contacts").eq("is_tenant", true));
  }
}
