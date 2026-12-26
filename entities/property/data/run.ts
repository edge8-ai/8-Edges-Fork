import { source } from "@/entities/property/adapters";
import { linkMembers, type MemberIO, type MemberLinkReport } from "@/entities/property/lib/member-links";
import { checkOpenRecords, type OpenCheckReport } from "@/entities/property/lib/open-check";
import { reconcile, type Reconciliation } from "@/entities/property/lib/reconcile";
import type { CursorName, Measure, OpenTable, PropertySource, Resource, SourceGet } from "@/entities/property/lib/source";
import { syncSource, type Cursor, type SyncReport, type SyncStore } from "@/entities/property/lib/sync";
import { zonedClock } from "@/kernel/config/dates";
import type { LoginFailure } from "@/kernel/sync/shared-login";
import { connectionOf, isConfigured, runLogin } from "./login";
import { memberIO } from "./member-links";
import { syncSettings } from "./settings";
import { countOurs, markRecordsGone, openIds, syncStore } from "./sync-store";

// One sync with its I/O wired: the schedule and a person's button both come here. Nothing happens
// until the system is connected and the agency's time zone is set, because a date read in the wrong
// zone would be a wrong date on somebody's list.

/** The function may run 300 s; stop starting new work at 240 s. */
const BUDGET_MS = 240_000;
/** The open-records check stops asking after this long, and always before the function's limit. */
const OPEN_CHECK_MS = 45_000;
const RUN_LIMIT_MS = 270_000;
/** The weekly sweep for deletions runs on Sundays, where the agency is. */
const SWEEP_WEEKDAY = 0;
// Work that runs by the calendar is due again after this, not a whole day, so a run a little
// earlier than yesterday's still does it.
const DUE_AFTER_MS = 20 * 3_600_000;

type Settings = { zone: string; historyFrom: string | null };
export type RunIO = {
  source: PropertySource;
  get: SourceGet;
  store: SyncStore;
  members: MemberIO;
  countOurs: (m: Measure) => Promise<number>;
  openIds: (table: OpenTable) => Promise<string[]>;
  markGone: (table: OpenTable, ids: string[]) => Promise<void>;
};
export type RunReport = {
  sync: SyncReport;
  members: MemberLinkReport;
  reconciliation: Reconciliation | null;
  /** Null after a run that did not finish, whose open rows may be out of date. */
  openCheck: OpenCheckReport | { error: string } | null;
};
export type RunOutcome = { skipped: string } | { failed: string; loginFailure: LoginFailure | null } | (RunReport & { loginFailure: LoginFailure | null });

/** What the sync still waits for, or the settings it runs with. */
async function readyToRun(): Promise<Settings | { skipped: string }> {
  if (!isConfigured(source)) return { skipped: `Not set up: waiting for ${source.login.variables.join(", ")}.` };
  if (!(await connectionOf(source))) return { skipped: `Set up. Next: someone with a ${source.name} sign-in connects it.` };
  const { zone, historyFrom } = await syncSettings();
  return zone ? { zone, historyFrom } : { skipped: "Connected. Next: set the agency's time zone." };
}

/** What a run owes beyond reading the resources. A run that never came or failed leaves its work due, so the next one does it. */
export function dueWork(cursors: ReadonlyMap<CursorName, Cursor>, at: Date, zone: string): { sweep: boolean; reconcile: boolean } {
  const due = (name: CursorName) => {
    const last = cursors.get(name)?.completedAt;
    return !last || at.getTime() - Date.parse(last) >= DUE_AFTER_MS;
  };
  return { sweep: zonedClock(at, zone).weekday === SWEEP_WEEKDAY && due("sweep"), reconcile: due("reconcile") };
}

/** A whole run with its I/O given. */
export async function runWith(io: RunIO, { zone, historyFrom }: Settings, opts: { dryRun: boolean; sweep?: boolean }): Promise<RunReport> {
  const startedAt = Date.now();
  const deadline = startedAt + BUDGET_MS;
  // Without the cursors nothing can say what is due, and the sync itself will report why it stopped.
  const cursors = await io.store.readCursors().catch(() => null);
  const due = cursors ? dueWork(cursors, new Date(startedAt), zone) : { sweep: false, reconcile: false };
  const sweep = opts.sweep ?? due.sweep;
  const sync = await syncSource({ source: io.source, zone, historyFrom, now: Date.now, deadline, dryRun: opts.dryRun, sweep, get: io.get, store: io.store });
  // After the members are read, so one that arrived this run is linked in it.
  const members = await linkMembers({ deadline, dryRun: opts.dryRun }, io.members);
  // A dry run is someone asking to see it, so it always reconciles.
  const reconciliation = !sync.incomplete && (opts.dryRun || due.reconcile) ? await reconcile(io.source, io.get, io.countOurs, deadline) : null;
  if (opts.dryRun) return { sync, members, reconciliation, openCheck: null };

  const at = new Date().toISOString();
  const finished = { completedAt: at, lastRunAt: at, success: true };
  // Best-effort: a mark that fails only means the work runs again next time.
  if (reconciliation) await io.store.writeCursor("reconcile", finished).catch(() => undefined);
  if (sweep && !sync.incomplete && sync.failures.length === 0) await io.store.writeCursor("sweep", finished).catch(() => undefined);

  const askUntil = Math.min(Date.now() + OPEN_CHECK_MS, startedAt + RUN_LIMIT_MS);
  const openCheck =
    sync.incomplete || sync.failures.length > 0
      ? null
      : await checkOpenRecords({
          record: io.source.record,
          openIds: io.openIds,
          get: (path) => io.get<unknown>(path, {}, { deadline: askUntil }),
          markGone: io.markGone,
          now: new Date(startedAt),
          deadline: askUntil,
        }).catch((err: unknown) => ({ error: err instanceof Error ? err.message : String(err) }));
  return { sync, members, reconciliation, openCheck };
}

/** One sync of the agency's system. `failedBefore` is the last login that failed, which is not tried again with the same token. */
export async function runSync(opts: { dryRun: boolean; sweep?: boolean; failedBefore?: LoginFailure | null }): Promise<RunOutcome> {
  const settings = await readyToRun();
  if ("skipped" in settings) return settings;
  const login = runLogin(source, opts.failedBefore ?? null);
  try {
    await login.token({ force: false });
  } catch (err) {
    return { failed: err instanceof Error ? err.message : String(err), loginFailure: login.failed()?.failure ?? null };
  }
  const report = await runWith({ source, get: source.reader(login.token), store: syncStore, members: memberIO, countOurs, openIds, markGone: markRecordsGone }, settings, opts);
  return { ...report, loginFailure: login.failed()?.failure ?? null };
}

/**
 * The sync's own read of a few resources, at once, for someone who has just finished something in
 * the system and says so here: what changed since each cursor. It never writes a cursor. The
 * scheduled run stays its only writer, so a read racing it cannot move the cursor past a record,
 * and the next run reads the same records again. No sweep, links or reconciliation.
 */
export async function syncNow(resources: readonly Resource[], budgetMs: number): Promise<{ skipped: string } | { sync: SyncReport }> {
  const settings = await readyToRun();
  if ("skipped" in settings) return settings;
  const login = runLogin(source, null);
  const store: SyncStore = { ...syncStore, writeCursor: async () => undefined };
  const sync = await syncSource(
    { source, zone: settings.zone, historyFrom: settings.historyFrom, now: Date.now, deadline: Date.now() + budgetMs, dryRun: false, sweep: false, get: source.reader(login.token), store },
    resources,
  );
  return { sync };
}
