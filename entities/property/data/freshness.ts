import { ReadFailure, mustRows } from "@/kernel/data/read";
import { companyOs } from "@/kernel/data/supabase";
import { freshnessOf, type Freshness, type StepRun } from "../lib/freshness";

const ROUTINE = "/api/cron/property-sync/";
const COLUMNS = "id, status, started_at, finished_at, incomplete:result->incomplete";
type RunRow = { id: string; status: string; started_at: string; finished_at: string | null; incomplete: unknown };

/**
 * How fresh the numbers are. Two reads, because a window of recent runs loses the last good one after
 * a long run of failures and would then say the system was never read. Raises on a failed read.
 */
export async function readFreshness(now = new Date()): Promise<Freshness> {
  const runs = () => companyOs.from("routine_runs").select(COLUMNS).eq("routine_id", ROUTINE);
  const [newest, ok] = await Promise.all([
    runs().in("status", ["ok", "error", "died"]).order("started_at", { ascending: false }).limit(1).then((r) => mustRows(r, "[property] the sync's newest run") as RunRow[]),
    runs().eq("status", "ok").not("finished_at", "is", null).order("started_at", { ascending: false }).limit(1).then((r) => mustRows(r, "[property] the sync's last good run") as RunRow[]),
  ]);
  const rows = [...newest, ...ok.filter((r) => r.id !== newest[0]?.id)];
  return freshnessOf(rows.map((r): StepRun => ({ status: r.status, started_at: r.started_at, finished_at: r.finished_at, incomplete: r.incomplete === true })), now);
}

/** The same for a page that only adds the line to its figures: a failed read is logged and comes back null, which the line says. Anything else is a bug and raises. */
export async function readFreshnessOrNull(now = new Date()): Promise<Freshness | null> {
  try {
    return await readFreshness(now);
  } catch (e) {
    if (!(e instanceof ReadFailure)) throw e;
    console.error("[property] could not read the sync's runs:", e.message);
    return null;
  }
}
