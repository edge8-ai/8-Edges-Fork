// Does our copy hold everything the other system has? (The other half of an
// incremental sync.)
//
// A sync that asks for "everything modified since my mark" is only as complete
// as its history. A window nobody ever asked for is never noticed, because
// nothing looks at both sides, and every run in between reports success. This
// sorts the difference between the two key lists, so a gap is found in a week.
//
// Nothing here deletes. A row the other system no longer lists is `gone`: it is
// asked for a second time by key, and only one absent from both answers may be
// marked, by the caller, reversibly.
import { instant } from "./instant";

/** Our copy of one row: when the other system last modified it, when we wrote it, and when it was marked gone. */
export type Held = { modifiedAt: string | null; writtenAt: string | null; goneAt?: string | null };

type Piles = {
  /** They have it, we do not, and it is older than the mark: no later run will fetch it. */
  missing: string[];
  /** We hold an older copy, also from before the mark: no later run will refresh it. */
  stale: string[];
  /** Missing or stale, but modified since the mark: the next run takes it. Not a fault. */
  pending: string[];
  /** We hold it and they no longer list it. */
  gone: string[];
  /** Marked gone before, and still not listed: known, not news. */
  marked: string[];
};

/**
 * `cutoff` is the instant after which the sync still owns a change: its mark
 * less its overlap, or null when it has none, and then nothing can be pending.
 * `startedAt` is when the reading of their list began.
 */
export function comparePiles(
  theirs: ReadonlyMap<string, string | null>,
  ours: ReadonlyMap<string, Held>,
  { cutoff, startedAt }: { cutoff: Date | null; startedAt: Date },
): Piles {
  const out: Piles = { missing: [], stale: [], pending: [], gone: [], marked: [] };
  for (const [key, modified] of theirs) {
    const at = instant(modified);
    const held = ours.get(key);
    if (held && !held.goneAt) {
      const mine = instant(held.modifiedAt);
      if (mine !== null && (at === null || at <= mine)) continue;
    }
    // A row marked gone that they list again is stale whatever its date:
    // fetching it is what clears the mark.
    const pile = held ? "stale" : "missing";
    out[cutoff && at !== null && at > cutoff.getTime() ? "pending" : pile].push(key);
  }
  for (const [key, held] of ours) if (held.goneAt && !theirs.has(key)) out.marked.push(key);
  out.gone = goneKeys(theirs, ours, startedAt);
  for (const pile of Object.values(out)) pile.sort();
  return out;
}

/**
 * The keys we hold that their list no longer has. A row we wrote after the
 * reading began may simply be newer than the list, so it is not one of them.
 */
export function goneKeys(theirs: { has(key: string): boolean }, ours: ReadonlyMap<string, Omit<Held, "modifiedAt">>, startedAt: Date): string[] {
  // To the second, as `instant` reads: a row written within the same second is left for the next run.
  const began = Math.floor(startedAt.getTime() / 1000) * 1000;
  return [...ours]
    .filter(([key, held]) => !theirs.has(key) && !held.goneAt && (instant(held.writtenAt) ?? -Infinity) < began)
    .map(([key]) => key)
    .sort();
}

/**
 * Asks again, by key, and answers the ones still absent. The list and this are
 * different requests, so a row has to be missing from both. More than `limit`
 * is a clean-up over there or a short read, and a person should look at the
 * list first: it is refused, and nothing is asked.
 */
export async function confirmGone(
  keys: readonly string[],
  stillThere: (batch: string[]) => Promise<Iterable<string>>,
  { batchSize, limit }: { batchSize: number; limit: number },
): Promise<{ ok: true; gone: string[] } | { ok: false; error: string }> {
  if (keys.length > limit) return { ok: false, error: `${keys.length} rows are gone, over the limit of ${limit}: a clean-up there, or a short read` };
  const found = new Set<string>();
  for (let i = 0; i < keys.length; i += batchSize) {
    for (const key of await stillThere(keys.slice(i, i + batchSize))) found.add(key);
  }
  return { ok: true, gone: keys.filter((key) => !found.has(key)) };
}
