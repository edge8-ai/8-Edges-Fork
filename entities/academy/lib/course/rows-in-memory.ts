// A CourseTable held in memory, for the tests of ./rows.ts and of the catalog
// over a shared table. It behaves as the database table does where it matters:
// a slug has one row, a write over a row happens only while the row is still as
// it was seen, and what is read is a copy, never the stored object itself.
import { existsSync } from "node:fs";
import path from "node:path";
import { rowsIn, type CourseRow, type CourseTable, type Seen } from "./rows";

export type MemoryTable = CourseTable & {
  /** Runs once, just before the next write is judged: the place another writer gets in. */
  beforeNextWrite(interfere: () => void | Promise<void>): void;
  /** How many writes were asked for, kept or refused. */
  writes(): number;
};

const copy = <T>(value: T): T => structuredClone(value);
const same = (row: CourseRow, seen: Seen) => row.version === seen.version && row.draft_at === seen.draft_at;

export function memoryTable(start: CourseRow[] = []): MemoryTable {
  const rows = new Map(start.map((r) => [r.slug, copy(r)]));
  let interfere: (() => void | Promise<void>) | null = null;
  let asked = 0;
  // Every write gives way once first, as a request to a database does, so two changes at once do interleave.
  const judged = async () => {
    asked++;
    const run = interfere;
    interfere = null;
    await (run ? run() : Promise.resolve());
  };
  return {
    all: async () => [...rows.values()].map(copy),
    one: async (slug) => copy(rows.get(slug) ?? null),
    async add(row) {
      await judged();
      if (rows.has(row.slug)) return false;
      rows.set(row.slug, copy(row));
      return true;
    },
    async put(row, seen) {
      await judged();
      const stored = rows.get(row.slug);
      if (!stored || !same(stored, seen)) return false;
      rows.set(row.slug, copy(row));
      return true;
    },
    async drop(slug, seen) {
      await judged();
      const stored = rows.get(slug);
      if (!stored || !same(stored, seen)) return false;
      rows.delete(slug);
      return true;
    },
    beforeNextWrite(run) {
      interfere = run;
    },
    writes: () => asked,
  };
}

/**
 * A stand-in for data/course-store.ts over one table in memory, for a test's
 * vi.mock of it. Media in a course's folder is looked for where the store looks;
 * the media the connector keeps is held in memory too.
 */
export function memoryStore() {
  let table = memoryTable();
  let media = new Map<string, Uint8Array>();
  return {
    module: {
      readStoredRows: () => rowsIn(table).readStoredRows(),
      changeStoredRow: (slug: string, change: (row: CourseRow | null) => CourseRow | null) => rowsIn(table).changeStoredRow(slug, change),
      hasMedia: (slug: string, name: string) => existsSync(path.join(process.cwd(), "public/academy", slug, name)),
      keptNames: async (folder: string) => new Set([...media.keys()].filter((k) => k.startsWith(`${folder}/`)).map((k) => k.slice(folder.length + 1))),
      keepBytes: async (folder: string, name: string, bytes: Uint8Array) => void media.set(`${folder}/${name}`, bytes),
      keptBytes: async (folder: string, name: string) => media.get(`${folder}/${name}`) ?? null,
    },
    /** The media kept through it, by folder/name. */
    media: () => media,
    /** The table behind it, to look in or to interfere with. */
    table: () => table,
    /** Start again with no rows. */
    reset() {
      table = memoryTable();
      media = new Map();
    },
  };
}
