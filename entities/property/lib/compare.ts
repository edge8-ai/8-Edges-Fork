import { createHash } from "node:crypto";
import type { HashColumn, Mode, SourceRow } from "./source";

// Whether a whole read says anything new. Pure: the sync reads the stored hashes and writes what
// this picks.

/** A stored row, as a comparison reads it. `present` is false once a full read has stopped returning it. */
export type StoredHash = { hash: string | null; present: boolean };

/** What a row says, to tell whether a later read says the same. Taken before its stamps, so they do not count. */
export function rowHash(row: Record<string, unknown>): string {
  return createHash("sha1").update(JSON.stringify(row)).digest("base64");
}

/** The rows worth writing, each carrying its hash: new, or saying something other than what is stored. */
export function changedRows(mode: Mode, column: HashColumn, rows: SourceRow[], stored: ReadonlyMap<string, StoredHash>) {
  const toWrite: SourceRow[] = [];
  let unchanged = 0;
  let unmatched = 0;
  const patching = mode === "patch";
  for (const row of rows) {
    const was = stored.get(row.id);
    // A patch only ever changes a row that exists.
    if (patching && !was) {
      unmatched += 1;
      continue;
    }
    const hash = rowHash(row);
    // A row a full read had stopped returning has come back, and its flag must clear even if it says the same.
    const returning = !patching && was?.present === false;
    if (was?.hash === hash && !returning) unchanged += 1;
    else toWrite.push({ ...row, [column]: hash });
  }
  return { toWrite, unchanged, unmatched };
}

/** The stored rows this whole read did not return, and that are not already marked. */
export function absentIds(mode: Mode, rows: SourceRow[], stored: ReadonlyMap<string, StoredHash>): string[] {
  const read = new Set(rows.map((r) => r.id));
  return [...stored].filter(([id, was]) => !read.has(id) && (mode === "patch" ? was.hash !== null : was.present)).map(([id]) => id);
}
