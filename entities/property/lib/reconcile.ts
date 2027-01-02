import type { Measure, PropertySource, SourceGet } from "./source";

// What the agency's own system holds beside what the copy holds, so somebody can agree the counts
// match. The other side comes from counting a list, page by page; ours is injected, as the sync's
// store is.

export type ReconcileRow = { measure: string; theirs: number | null; ours: number | null; error?: string };
export type Reconciliation = { rows: ReconcileRow[]; error?: string };

type Counted = Pick<PropertySource, "counts" | "dialect">;

async function countList(get: SourceGet, path: string, { pageSize, offset, limit }: Counted["dialect"], deadline: number): Promise<{ count: number } | { error: string }> {
  let count = 0;
  for (let skip = 0; ; skip += pageSize) {
    if (Date.now() >= deadline) return { error: `no time left to count ${path}` };
    const res = await get<unknown[]>(path, { [offset]: skip, [limit]: pageSize }, { deadline });
    if (!res.ok) return { error: res.error };
    const n = Array.isArray(res.data) ? res.data.length : 0;
    count += n;
    if (n < pageSize) return { count };
  }
}

export async function reconcile(source: Counted, get: SourceGet, countOurs: (m: Measure) => Promise<number>, deadline: number): Promise<Reconciliation> {
  const rows: ReconcileRow[] = [];
  let error: string | undefined;
  for (const m of source.counts) {
    const listed = m.list ? await countList(get, m.list, source.dialect, deadline) : null;
    if (listed && "error" in listed) error ??= listed.error;
    const row: ReconcileRow = { measure: m.name, theirs: listed && "count" in listed ? listed.count : null, ours: null };
    try {
      row.ours = await countOurs(m.measure);
    } catch (err) {
      row.error = err instanceof Error ? err.message : String(err);
    }
    rows.push(row);
  }
  return { rows, ...(error ? { error } : {}) };
}
