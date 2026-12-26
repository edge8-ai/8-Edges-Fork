import { z } from "zod";
import { afterSync } from "@/entities/property/data/after-sync";
import { runSync } from "@/entities/property/data/run";
import { currentRunId, routineResult, withRoutineRun } from "@/kernel/audit/routine-runs";
import { anotherRunGoing, lastRecorded } from "@/kernel/data/sync-runs";

/**
 * The Vercel cron schedule this routine runs on: every 15 minutes, all day, because an agency can be
 * in any time zone. Read as text by scripts/gen-deployment.mjs into vercel.json, so nothing imports it.
 * @generator
 */
export const schedule = "*/15 * * * *";

/**
 * What Settings -> Agents says about this routine. Read as text by scripts/gen-deployment.mjs, so it
 * keeps one literal shape.
 * @generator
 */
export const automation = {
  name: "Property sync",
  description: "Every 15 minutes. Reads what changed in the agency's property system (its people, contacts, units, tenancies, inspections, jobs and tasks) and never writes to it. Points each of its logins at the team member with the same email, and never makes a person. Then checks the property lists against what it read and keeps the day's figures. Skipped until the system is connected.",
  content: ["Property records", "Property lists"],
  apps: ["PropertyMe", "Supabase"],
};

const ROUTINE = "/api/cron/property-sync/";
const Failure = z.object({ fingerprint: z.string(), refused: z.boolean(), at: z.string() });

// Not connected is the normal state until somebody connects it: the run is skipped with what it waits
// for, never an error. A resource that still fails after its retries makes the run an error, by the
// kernel's rule. A member that could not be linked and an open record that could not be asked about
// are their own reports, never this run's failures. So is what the lists do afterwards, which waits for
// a complete sync: judged against half a read, they would say things that are not so.
async function handler() {
  if (await anotherRunGoing(ROUTINE, { runId: currentRunId(), maxSeconds: 300, now: new Date() })) {
    return routineResult({ status: "skipped", reason: "Another run is still going." });
  }
  const failedBefore = Failure.safeParse(await lastRecorded(ROUTINE, "login_failure"));
  const out = await runSync({ dryRun: false, failedBefore: failedBefore.success ? failedBefore.data : null });
  if ("skipped" in out) return routineResult({ status: "skipped", reason: out.skipped });
  if ("failed" in out) return routineResult({ status: "ok", login_failure: out.loginFailure, failures: [{ subject: "login", step: "authorise", error: out.failed }] });
  const { sync, members, reconciliation, openCheck, loginFailure } = out;
  const lists = sync.incomplete || sync.failures.length > 0 ? null : await afterSync();
  return routineResult({
    status: "ok",
    written: sync.written,
    invalid: sync.invalid,
    incomplete: sync.incomplete,
    resources_done: sync.resourcesDone,
    members_linked: members.linked,
    member_links: members,
    resources: sync.resources,
    reconciliation,
    open_check: openCheck,
    lists,
    login_failure: loginFailure,
    failures: sync.failures,
  });
}

// Every run is recorded in company_os.routine_runs (Settings -> Agents).
export const GET = (req: Request) => withRoutineRun(ROUTINE, req, handler);
