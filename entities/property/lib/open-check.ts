import type { Fetched, OpenTable, PropertySource } from "./source";

// Which open tasks, jobs and inspections the agency's system no longer has.
//
// The sync cannot tell: those feeds only reach back so far (partialFeed, lib/sync.ts), so a row
// missing from them is not gone, and no feed reports a deletion. A task deleted there would stay on
// somebody's list here for good.
//
// So each open record is asked about by its own id, a share a run: every quarter of an hour of the
// day takes the ids that hash to it, so each open record is asked about once a day and no table has
// to remember where it got to. A record is gone only when the system answers 404 twice in a row.
// Any other answer, an error included, leaves it as it is.

const TABLES: readonly OpenTable[] = ["property_tasks", "property_jobs", "property_inspections"];
/** One slot for each run of the day (crons/property-sync.ts runs every 15 minutes). */
export const SLOTS = 96;
/** Requests in flight at once: polite to the system, quick enough for a run's share. */
const CONCURRENCY = 4;

/** The run's slot: its quarter of an hour of the day, in UTC as the schedule is. */
export const slotAt = (now: Date): number => now.getUTCHours() * 4 + Math.floor(now.getUTCMinutes() / 15);

/** FNV-1a: a stable, evenly spread hash of an id, so each id belongs to one slot, always the same. */
function hash(id: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}

export const inSlot = (id: string, slot: number) => hash(id) % SLOTS === slot;

export type OpenCheckDeps = {
  /** Where one record is asked for. */
  record: PropertySource["record"];
  /** The ids of a table's open rows. */
  openIds: (table: OpenTable) => Promise<string[]>;
  get: (path: string) => Promise<Fetched<unknown>>;
  markGone: (table: OpenTable, ids: string[]) => Promise<void>;
  now: Date;
  /** Stop asking at this time (ms); what is left waits for the same slot tomorrow. */
  deadline: number;
};

export type OpenCheckReport = {
  slot: number;
  checked: number;
  /** Asked twice, 404 both times, and marked gone. */
  gone: { table: OpenTable; id: string }[];
  /** Answers that were neither the record nor a 404: never read as gone. */
  errors: number;
  /** In this run's share, but past the deadline. */
  unchecked: number;
};

const notFound = (r: Fetched<unknown>) => !r.ok && r.status === 404;

export async function checkOpenRecords(d: OpenCheckDeps): Promise<OpenCheckReport> {
  const slot = slotAt(d.now);
  const out: OpenCheckReport = { slot, checked: 0, gone: [], errors: 0, unchecked: 0 };
  const queue: { table: OpenTable; id: string }[] = [];
  for (const table of TABLES) for (const id of await d.openIds(table)) if (inSlot(id, slot)) queue.push({ table, id });

  let next = 0;
  async function worker(): Promise<void> {
    while (next < queue.length) {
      if (Date.now() >= d.deadline) return;
      const job = queue[next++];
      out.checked += 1;
      const first = await d.get(d.record[job.table](job.id));
      if (first.ok) continue;
      if (!notFound(first)) {
        out.errors += 1;
        continue;
      }
      // Once more before believing it.
      const second = await d.get(d.record[job.table](job.id));
      if (notFound(second)) out.gone.push(job);
      else if (!second.ok) out.errors += 1;
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  out.unchecked = queue.length - out.checked;

  for (const table of TABLES) {
    const ids = out.gone.filter((g) => g.table === table).map((g) => g.id);
    if (ids.length > 0) await d.markGone(table, ids);
  }
  return out;
}
