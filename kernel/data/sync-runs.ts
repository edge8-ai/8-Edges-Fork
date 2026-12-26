// What a sync reads back from its own runs in company_os.routine_runs, so it
// keeps no state of its own: what an earlier run recorded, whether another run
// is still going, and whether each sync has succeeded lately.
import { mustPagesIn, mustRows } from "@/kernel/data/read";
import { companyOs } from "@/kernel/data/supabase";
import type { Invariant } from "@/kernel/audit/invariants";

/**
 * The value the routine's latest run recorded under `key` in its result, or null.
 * Each step of a sync keeps its own mark this way: with one shared mark, a step
 * that keeps failing holds back every other step's.
 */
export async function lastRecorded(routineId: string, key: string): Promise<unknown> {
  const rows = mustRows(
    await companyOs
      .from("routine_runs")
      .select("result")
      .eq("routine_id", routineId)
      .not(`result->>${key}`, "is", null)
      .order("started_at", { ascending: false })
      .limit(1),
    `routine_runs: ${routineId}'s last ${key}`,
  );
  const result = rows[0]?.result;
  return result && typeof result === "object" && !Array.isArray(result) ? (result[key] ?? null) : null;
}

/**
 * Whether another run of the routine is going: a tick that overlaps a slow run,
 * or a person's Refresh during one. The earliest run goes on and the others step
 * aside, so two never read the other system at once. A run older than
 * `maxSeconds` was killed and does not count.
 */
export async function anotherRunGoing(routineId: string, { runId, maxSeconds, now }: { runId: string | null; maxSeconds: number; now: Date }): Promise<boolean> {
  const going = mustRows(
    await companyOs
      .from("routine_runs")
      .select("id, started_at")
      .eq("routine_id", routineId)
      .eq("status", "running")
      .gte("started_at", new Date(now.getTime() - maxSeconds * 1000).toISOString()),
    `routine_runs: ${routineId}'s running`,
  );
  const first = [...going].sort((a, b) => a.started_at.localeCompare(b.started_at) || a.id.localeCompare(b.id))[0];
  return Boolean(first) && first.id !== runId;
}

type RecentRun = { routine_id: string; status: string; summary: string | null; error: string | null };

/**
 * The freshness alarm: each routine has an ok run since `since(now)`, whatever
 * started it. A schedule that fired proves only that the run began; this reads
 * what became of it, and says what happened instead.
 */
export function routinesSucceeded({ id, name, routines, since }: { id: string; name: string; routines: string[]; since: (now: Date) => Date }): Invariant {
  return {
    id,
    name,
    check: async (now) => {
      const from = since(now).toISOString();
      // Every page: a sync that runs every few minutes passes a thousand runs in
      // days, and a cut list would hide the ok run of a slower one.
      const rows = await mustPagesIn<RecentRun>(routines, "routine_runs: recent syncs", (slice, start, end) =>
        companyOs
          .from("routine_runs")
          .select("routine_id, status, summary, error")
          .in("routine_id", slice)
          .gte("started_at", from)
          .order("started_at", { ascending: false })
          .order("id")
          .range(start, end),
      );
      const ok = new Set(rows.filter((r) => r.status === "ok").map((r) => r.routine_id));
      const missing = routines.filter((r) => !ok.has(r));
      if (missing.length === 0) return { ok: true, detail: `${routines.length} of ${routines.length} succeeded since ${from}` };
      const named = missing.map((routine) => {
        const last = rows.find((r) => r.routine_id === routine);
        const why = last?.summary?.trim() || last?.error?.trim().split("\n").pop()?.trim();
        return `${routine} (${last ? [last.status, why?.slice(0, 300)].filter(Boolean).join(": ") : "no run"})`;
      });
      return { ok: false, detail: `${missing.length} of ${routines.length} have no successful run since ${from}: ${named.join(", ")}` };
    },
  };
}
