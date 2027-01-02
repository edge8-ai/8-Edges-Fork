// What a failed read means, said at the read (A.12).
//
// A PostgREST call hands back `{ data, error }`, and the repo's habit is
// `if (error) console.error(...)` followed by `return data ?? []`. That reads as
// handling the error — CLAUDE.md Rule 2 asks for exactly it — but the value the
// caller receives is the same one an empty table produces. The failure is gone
// by the time anything can act on it, so a database hiccup renders as absence:
// on 19 Sep 2026 three capability reads feeding the team hub's sidebar each
// returned false on a failed read, silently removing navigation from a person's
// hub, and `entities/team/lib/hiring.ts` did not bind `error` at all.
//
// The fix is not a third spelling of the same thing. It is to make the caller
// say which of these situations they are in, because only the caller knows:
//
//   mustRows / mustCount — a failure here produces a WRONG ANSWER. Raise it.
//     Anything that decides what a person may see or do, and any guard whose
//     "no rows" branch is the permissive one, belongs here.
//
//   readOr / countOr / orFallback — a failure here costs something the page can do without.
//     The caller names the fallback, so the choice is visible in the code
//     rather than implied by a `?? []`, and the failure is still logged. These
//     deliberately collapse "failed" into "empty" — that is what tolerating a
//     failure means — which is exactly why they log and the must* ones do not.
//     Reach for them only when the fallback is a correct answer.
//
//   orError — the caller returns the failure itself (`{ ok: false, error }`),
//     so a read that raises is handed back as `{ data, error }`.
//
// Each is one line at the call site, and which one is used says what a failure
// means there. That is the whole point: before, the cases were spelled
// identically and only a comment, when there was one, said which was meant.

/**
 * A read that could not be performed — distinct from a read that found nothing.
 * Thrown by the `must*` reads and rendered by the surface's error boundary
 * (`app/error.tsx` and the per-surface `error.tsx` files), which is a page the
 * person can retry rather than a screen that quietly lost a section.
 */
export class ReadFailure extends Error {
  readonly what: string;
  /** Not `cause`: the standard Error.cause holds an Error, this is its message. */
  readonly reason: string;
  constructor(what: string, reason: string) {
    super(`read failed: ${what}: ${reason}`);
    this.name = "ReadFailure";
    this.what = what;
    this.reason = reason;
  }
}

// A PostgREST response is a discriminated union — `{ data: T; error: null }` or
// `{ data: null; error: PostgrestError }` — so these take the response type
// itself and read the row type off it. Unifying the union against a single
// `{ data: T | null }` shape makes the compiler give up and infer `never`.
type Read = { data: unknown; error: { message: string } | null };
type Count = { count: number | null; error: { message: string } | null };

/**
 * `what` identifies the read in the log and the error: "[team/hub] staff_assignments".
 * Rows, never null: an empty result is `[]`, a failure is raised.
 */
export function mustRows<R extends { data: unknown[] | null; error: { message: string } | null }>(
  res: R,
  what: string,
): NonNullable<R["data"]> {
  if (res.error) throw new ReadFailure(what, res.error.message);
  return (res.data ?? []) as NonNullable<R["data"]>;
}

/**
 * A count, never defaulted. `head: true` counts come back with `data: null`, so
 * a missing count with no error is a genuine zero.
 */
export function mustCount(res: Count, what: string): number {
  if (res.error) throw new ReadFailure(what, res.error.message);
  return res.count ?? 0;
}

/**
 * The tolerant read. The caller states what the page shows when the read fails,
 * and the failure is logged rather than lost. Use when the fallback is a
 * genuinely acceptable answer — not because handling the error is awkward.
 */
// `F` is separate from the row type so the fallback can be a different shape —
// most often `null` or `[]`, which would otherwise collapse the row type to
// `never` when the compiler tried to unify the two.
export function readOr<R extends Read, F>(res: R, what: string, fallback: F): NonNullable<R["data"]> | F {
  if (res.error) {
    console.error(`[read] ${what}`, res.error.message);
    return fallback;
  }
  return (res.data ?? fallback) as NonNullable<R["data"]> | F;
}

/**
 * `readOr` for a read that raises by itself, such as the named reads of
 * kernel/data/people.ts. `readOr` cannot serve them: it takes the database's
 * answer, and a read that raised has none to give. Only a ReadFailure becomes
 * the fallback; any other error is a bug and goes on up.
 *
 * Never use it for a value that is about to be written back: the fallback would
 * overwrite what the read could not see.
 */
// The fallback is the read's own shape or null, and not any type at all: `new
// Map()` is a Map<any, any>, and a looser signature would take it as a second
// shape and turn every row the caller reads into `any`.
export function orFallback<T>(read: Promise<T>, what: string, fallback: NoInfer<T>): Promise<T>;
export function orFallback<T>(read: Promise<T>, what: string, fallback: null): Promise<T | null>;
export async function orFallback<T>(read: Promise<T>, what: string, fallback: T | null): Promise<T | null> {
  try {
    return await read;
  } catch (err) {
    if (!(err instanceof ReadFailure)) throw err;
    console.error(`[read] ${what}`, err.message);
    return fallback;
  }
}

/**
 * A read that raises, handed back as `{ data, error }`, for a caller whose own
 * answer carries the failure: an action's `{ ok: false, error }`, a route's
 * 500, a send gate's "try again". The message is the database's own, without
 * the read's name in front, because the caller shows it. Only a ReadFailure
 * becomes an answer; any other error is a bug and goes on up.
 */
export async function orError<T>(read: Promise<T>): Promise<{ data: T; error: null } | { data: null; error: { message: string } }> {
  try {
    return { data: await read, error: null };
  } catch (err) {
    if (!(err instanceof ReadFailure)) throw err;
    return { data: null, error: { message: err.reason } };
  }
}

/** `readOr` for a count. */
export function countOr(res: Count, what: string, fallback: number): number {
  if (res.error) {
    console.error(`[read] ${what}`, res.error.message);
    return fallback;
  }
  return res.count ?? fallback;
}

/** How many rows PostgREST answers in one request at most. */
export const PAGE_ROWS = 1000;

/**
 * Every page of a read, in order, each raised like `mustRows`. PostgREST answers
 * at most a thousand rows a request, so a read that can pass that (a company's
 * done cards, every party row of a set of quests) asks page by page until a
 * short page says it is done. The builder is rebuilt per page, because a
 * PostgREST builder is single use, so the caller passes a function of the
 * range; give it a stable `.order(...)` or the pages may overlap.
 */
export async function mustPages<R>(
  what: string,
  page: (from: number, to: number) => PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>,
): Promise<R[]> {
  const rows: R[] = [];
  for (let from = 0; ; from += PAGE_ROWS) {
    const batch = mustRows(await page(from, from + PAGE_ROWS - 1), what) as R[];
    rows.push(...batch);
    if (batch.length < PAGE_ROWS) return rows;
  }
}

/** How many ids one `.in(column, ids)` filter carries: PostgREST puts them in the URL, and a hundred uuids stay well inside its length. */
export const IN_CHUNK = 100;

/**
 * Every page of a read for every chunk of `ids`, raised like `mustRows`. A read
 * that filters by a set of ids (`.in("person_id", ids)`) has two limits at once:
 * the URL the ids ride in, and the thousand rows a page holds; this walks both.
 * Four entities' act-facts reads (LD.7a) each carried their own copy of this
 * loop, which is the second copy CLAUDE.md rule 3 warns against, so it lives here.
 * The builder is rebuilt per call, as in `mustPages`; give it a stable `.order(...)`.
 */
export async function mustPagesIn<R>(
  ids: readonly string[],
  what: string,
  read: (slice: string[], from: number, to: number) => PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>,
): Promise<R[]> {
  const rows: R[] = [];
  for (let i = 0; i < ids.length; i += IN_CHUNK) {
    const slice = ids.slice(i, i + IN_CHUNK);
    rows.push(...(await mustPages<R>(what, (from, to) => read(slice, from, to))));
  }
  return rows;
}
