// The database fake for the portal's scope tests: one client never reads
// another's rows (I2.332.2, I2.332.3). The house fake answers whatever a test
// scripted, whichever filters the query carried, so it cannot show this. The
// tables here hold rows of two companies and the fake applies the filters, so a
// dropped or wrong scope returns the other company's row and fails.
import { storageFor } from "@/kernel/data/testing/fake-company-os";
import type { PortalActor } from "@/kernel/identity/portal-auth";

export type Row = Record<string, unknown>;
type Failure = { message: string; code?: string };
type Answer = { data: unknown; error: Failure | null };
type Query = PromiseLike<Answer> & {
  select: (columns: string) => Query;
  insert: (row: Row) => Query;
  update: (patch: Row) => Query;
  order: () => Query;
  limit: (n: number) => Query;
  eq: (column: string, value: unknown) => Query;
  neq: (column: string, value: unknown) => Query;
  in: (column: string, values: unknown[]) => Query;
  not: (column: string, op: string, value: unknown) => Query;
  maybeSingle: () => Promise<Answer>;
  single: () => Promise<Answer>;
};

export const tables: Record<string, Row[]> = {};
const failing = new Map<string, Failure>();
export const selects: { table: string; columns: string }[] = [];
export const writes: { table: string; row: Row; to: unknown[] }[] = [];

/** From now until the next reset, every query on this table fails. */
export function fail(table: string, failure: Failure = { message: "connection reset" }): void {
  failing.set(table, failure);
}

export function resetTables(rows: Record<string, Row[]>): void {
  for (const table of Object.keys(tables)) delete tables[table];
  Object.assign(tables, rows);
  failing.clear();
  selects.length = 0;
  writes.length = 0;
}

/** The join a select names `name`: "scope:ai_programs!key!inner(company_id)" is ai_programs, inner, named scope. */
function joinNamed(columns: string, name: string): { table: string; inner: boolean } | null {
  for (const [, alias, table, hints] of columns.matchAll(/(?:(\w+):)?(\w+)((?:!\w+)*)\(/g)) {
    if ((alias ?? table) === name) return { table, inner: hints.split("!").includes("inner") };
  }
  return null;
}

/** A row as the select names it: a join's row, kept in the fixture under its table's name, answers to its alias too. */
function named(row: Row, columns: string): Row {
  const out = { ...row };
  for (const [, alias, table] of columns.matchAll(/(\w+):(\w+)(?:!\w+)*\(/g)) if (table in row) out[alias] = row[table];
  return out;
}

function query(table: string): Query {
  let rows = tables[table];
  if (!rows) throw new Error(`no rows given for ${table}`);
  let columns = "";
  let write: { table: string; row: Row; to: unknown[] } | null = null;
  const answer = (): Answer => {
    const failure = failing.get(table);
    if (failure) return { data: null, error: failure };
    if (write) writes.push({ ...write, to: rows.map((r) => r.id) });
    return { data: rows.map((r) => named(r, columns)), error: null };
  };
  const keep = (column: string, test: (value: unknown) => boolean): Query => {
    const [join, far] = column.split(".");
    if (far === undefined) {
      rows = rows.filter((r) => test(r[column]));
      return builder;
    }
    // PostgREST refuses a filter on a join the select does not name. It drops a
    // row for a column of the joined one only when the join is inner: any other
    // join is emptied and the row stays, which is the leak.
    const joined = joinNamed(columns, join);
    if (!joined) throw new Error(`${table} is filtered on ${column}, and its select names no join ${join}`);
    if (joined.inner) rows = rows.filter((r) => test((r[joined.table] as Row | null | undefined)?.[far]));
    return builder;
  };
  const first = async (): Promise<Answer> => {
    const { data, error } = answer();
    return { data: (data as Row[] | null)?.[0] ?? null, error };
  };
  const builder: Query = {
    select: (named) => {
      columns = named;
      selects.push({ table, columns });
      return builder;
    },
    insert: (row) => {
      rows = [{ ...row, id: `new-${table}` }];
      write = { table, row, to: [] };
      return builder;
    },
    update: (patch) => {
      write = { table, row: patch, to: [] };
      return builder;
    },
    order: () => builder,
    limit: (n) => {
      rows = rows.slice(0, n);
      return builder;
    },
    eq: (column, value) => keep(column, (v) => v === value),
    neq: (column, value) => keep(column, (v) => v !== value),
    in: (column, values) => keep(column, (v) => values.includes(v)),
    not: (column, op, value) => {
      if (op !== "is") throw new Error(`the fake does not read not.${op}`);
      return keep(column, (v) => (v ?? null) !== value);
    },
    maybeSingle: first,
    single: first,
    then: (resolve, reject) => Promise.resolve().then(answer).then(resolve, reject),
  };
  return builder;
}

/** The module shape `vi.mock("@/kernel/data/supabase", scopedSupabase)` wants. Storage is the house fake's, which a test scripts and resets there. */
export const scopedSupabase = () => ({
  companyOs: { from: query },
  companyOsUntyped: { from: query },
  supabase: { storage: { from: storageFor } },
});

export const actorOf = (personId: string, companies: Record<string, string>) =>
  ({
    personId,
    email: `${personId}@client.test`,
    companyScope: Object.keys(companies),
    memberships: Object.entries(companies).map(([companyId, role]) => ({ companyId, companyName: companyId, role })),
    impersonation: null,
  }) as unknown as PortalActor;
