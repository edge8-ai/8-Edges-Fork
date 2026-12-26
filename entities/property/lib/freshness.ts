// How old the property data is, and whether to trust it, from the sync's own runs. The sync runs
// every 15 minutes, day and night, so there are no quiet hours to allow for:
//   failed   the newest finished run failed (error, or died);
//   never    no run has ever finished ok;
//   stale    two scheduled runs missed since the newest ok one, each given five minutes to finish;
//   partial  the newest ok run stopped at its time budget;
//   fresh    none of those.
// Pure; data/freshness.ts reads.

export type StepRun = { status: string; started_at: string; finished_at: string | null; incomplete: boolean };

export type Freshness = {
  state: "fresh" | "partial" | "stale" | "failed" | "never";
  /** When the newest ok run finished: what the numbers are as at. */
  asAt: string | null;
  /** When the newest failed run started, in the failed state. */
  failedAt: string | null;
};

/** The sync's schedule (crons/property-sync.ts): on the quarter hour. */
const RUN_EVERY_MS = 15 * 60_000;
/** A run is counted as missed once it has had five minutes to finish. */
const GRACE_MS = 5 * 60_000;
const quarterHours = (ms: number) => Math.floor(ms / RUN_EVERY_MS);

/** How many scheduled runs came due after `since` and have had their time by `now`. */
export const missedRuns = (since: Date, now: Date) => Math.max(0, quarterHours(now.getTime() - GRACE_MS) - quarterHours(since.getTime()));

/** The state from the sync's runs, newest first: its newest finished run, and its newest ok one. */
export function freshnessOf(runs: readonly StepRun[], now: Date): Freshness {
  const ok = runs.find((r) => r.status === "ok" && r.finished_at);
  const newest = runs.find((r) => r.status === "ok" || r.status === "error" || r.status === "died");
  const asAt = ok?.finished_at ?? null;
  if (newest && newest.status !== "ok") return { state: "failed", asAt, failedAt: newest.started_at };
  if (!ok) return { state: "never", asAt, failedAt: null };
  const state = missedRuns(new Date(ok.started_at), now) >= 2 ? "stale" : ok.incomplete ? "partial" : "fresh";
  return { state, asAt, failedAt: null };
}
