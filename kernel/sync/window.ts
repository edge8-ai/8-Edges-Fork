// Which slice of the other system one run of an incremental sync reads, and
// whether the run may move its mark afterwards.
//
// The mark is the newest "last modified" a run has durably written. The next
// run resumes from it less an overlap, so a missed day heals itself, a healthy
// day is cheap, and nothing outside has to guess a window. Every write behind
// one of these is an upsert, so the overlap costs a little work and never loses
// a row to the boundary.
//
// The first mark is the one that matters. "Everything modified since X" is whole
// only if the first X is no later than the moment the history load STARTED
// reading. Set it later and whatever changed in between is never fetched, while
// every run reports success. compare.ts is what finds that.
import { instant } from "./instant";

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

type SyncWindow = { since: Date; until: Date | null; why: string };
type Refused = { ok: false; error: string };

type WindowAsk = {
  /** The stored mark, or null before the first run. */
  mark: string | null;
  now: Date;
  /** Overrides the mark, for a deliberate re-read. */
  since?: string;
  /** Closes the window at the top, to heal a named gap in the past. Needs `since`. */
  until?: string;
  overlapMs?: number;
  /** A window wider than this is a cleared mark or a mistyped date, not a day's work. */
  maxDays?: number;
  allowWide?: boolean;
};

/** Where this run starts, and why; or the reason there is no safe window. */
export function syncWindow(ask: WindowAsk): { ok: true; window: SyncWindow } | Refused {
  const { mark, now, overlapMs = HOUR_MS, maxDays = 45 } = ask;
  if (ask.until && !ask.since) return { ok: false, error: "a bounded window heals a named gap, so it needs both ends: since and until" };
  const from = instant(ask.since ?? mark);
  if (from === null) return { ok: false, error: "no mark yet and no start given: name the day the history load started, not today" };
  const since = ask.since ? from : from - overlapMs;
  const until = instant(ask.until);
  if (until !== null && until <= since) return { ok: false, error: "until is not after since, so the window would be empty" };
  // The limit is on how much a window holds, so a bounded one is measured end to
  // end: four days in March are four days, however long ago.
  const days = ((until ?? now.getTime()) - since) / DAY_MS;
  if (days > maxDays && !ask.allowWide) {
    return { ok: false, error: `refusing a ${Math.floor(days)}-day window; the limit is ${maxDays} days` };
  }
  return {
    ok: true,
    window: { since: new Date(since), until: until === null ? null : new Date(until), why: ask.since ? `since ${ask.since}` : `mark ${mark} less the overlap` },
  };
}

type RunEnd = {
  /** The stored mark before the run. */
  mark: string | null;
  /** The newest "last modified" the run read and wrote. */
  newest: string | null;
  /** The run read a closed window in the past. */
  bounded: boolean;
  /** The run stopped with rows still unread (pages.ts `cutShort`). */
  cutShort: boolean;
  /** Work the run started on what it wrote and did not finish (a rollup, a link). */
  unfinished: number;
};

/**
 * The mark after a run: once, at the end, and only for a clean open-ended one.
 * Pages may arrive in any order, so a mark moved page by page could pass a row a
 * later page was still carrying. It never moves backwards.
 */
export function markAfter(end: RunEnd): { mark: string | null; moved: boolean; why: string } {
  const held = (why: string) => ({ mark: end.mark, moved: false, why });
  if (end.bounded) return held("a bounded window in the past leaves the mark alone");
  if (end.cutShort) return held("held: the run hit its page limit, and an unread row may be older than the mark");
  if (end.unfinished > 0) return held(`held: ${end.unfinished} step(s) did not finish, and the next run must redo the same window`);
  const newest = instant(end.newest);
  if (newest === null) return held("unchanged: nothing was modified in this window");
  if (newest <= (instant(end.mark) ?? -Infinity)) return held("unchanged: nothing newer than the mark");
  return { mark: end.newest, moved: true, why: "moved to the newest row written" };
}
