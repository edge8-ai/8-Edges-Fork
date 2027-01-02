// A course as it is kept, and how rows are changed in a table that more than
// one server writes at once.
//
// Every server instance shares the table (../../data/course-store.ts), so there
// are no turns to take. A change is read, worked out, and written back only if
// the row is still as it was read; if someone else got in first, it is read and
// worked out again.
import type { CourseData } from "./schema";

/** One course as it is kept: what learners see, and the change that is waiting. */
export type CourseRow = {
  slug: string;
  /** What learners see. Null until the course is first published. */
  published: CourseData | null;
  /** How many times it was published through the connector. 0: it is still the course written in the app's code. */
  version: number;
  published_at: string | null;
  published_by: string | null;
  /** The waiting change. Learners never see it. */
  draft: CourseData | null;
  draft_at: string | null;
  draft_by: string | null;
};

/**
 * What tells one state of a row from the next. Every change the catalog makes
 * moves at least one of the two: a saved or edited draft has a new `draft_at`,
 * a discarded one has none, and publishing adds one to `version`.
 */
export type Seen = Pick<CourseRow, "version" | "draft_at">;

export const seenOf = (row: CourseRow): Seen => ({ version: row.version, draft_at: row.draft_at });

/** The few things the rows need of a table. Each write says whether it happened. */
export type CourseTable = {
  all(): Promise<CourseRow[]>;
  one(slug: string): Promise<CourseRow | null>;
  /** Add a row. False when the slug has one already. */
  add(row: CourseRow): Promise<boolean>;
  /** Write `row` over the stored one, only while that is still as `seen`. False when it is not. */
  put(row: CourseRow, seen: Seen): Promise<boolean>;
  /** Remove a row, only while it is still as `seen`. False when it is not. */
  drop(slug: string, seen: Seen): Promise<boolean>;
};

/** How many times a change is worked out again before giving up. Each try means another writer got in between a read and a write. */
export const TRIES = 5;

/** Thrown when a row kept changing under a change: nothing was written by it. */
export class RowBusy extends Error {
  constructor(slug: string) {
    super(`The course "${slug}" was being changed by someone else at the same time. Nothing was saved: try again.`);
    this.name = "RowBusy";
  }
}

/** The store's two functions (../../data/course-store.ts), over a shared table. */
export function rowsIn(table: CourseTable) {
  return {
    /** Every stored row. */
    readStoredRows: (): Promise<CourseRow[]> => table.all(),

    /**
     * Change one course's row and keep the result. `change` is given the stored
     * row, or null when there is none, and returns the row to keep, or null to
     * keep none. It may be called more than once, so it must only work out the
     * row. Nothing is written when it throws.
     */
    async changeStoredRow(slug: string, change: (row: CourseRow | null) => CourseRow | null): Promise<CourseRow | null> {
      for (let attempt = 0; attempt < TRIES; attempt++) {
        const stored = await table.one(slug);
        const next = change(stored);
        if (!stored && !next) return null;
        const written = !stored ? await table.add(next!) : next ? await table.put(next, seenOf(stored)) : await table.drop(slug, seenOf(stored));
        if (written) return next;
      }
      throw new RowBusy(slug);
    },
  };
}
