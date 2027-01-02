import { failuresFrom, routineResult, withRoutineRun } from "@/kernel/audit/routine-runs";
import { discardContractUpload, unsavedContractUploads } from "@/entities/org/lib/contracts";

/**
 * The Vercel cron schedule this routine runs on. Declared here, beside the
 * routine, and written into vercel.json by scripts/gen-deployment.mjs for the
 * entities a deployment installs. Read as text by the generator.
 * @generator
 */
export const schedule = "0 20 * * *";

/**
 * What Settings -> Agents says about this routine (Y.14). Read as text by
 * scripts/gen-deployment.mjs into kernel/audit/automations.json, so it keeps
 * one literal shape: double-quoted strings and arrays of them, nothing computed.
 * @generator
 */
export const automation = {
  name: "Contract sweep",
  description: "Daily at 03:00. Deletes contract PDFs that were uploaded on a team member's profile more than a day ago and never saved. A PDF any contract names is kept, a removed contract's included. A failed read deletes nothing, and so does a night that finds more than twenty.",
  content: ["Contracts"],
  apps: ["Supabase"],
};

// Vercel cron: daily 20:00 UTC (03:00 Asia/Ho_Chi_Minh), when nobody is
// uploading. The employment-contracts bucket's housekeeping (T1.110).
//
// A contract is in the bucket before any row names it: the browser stores the
// PDF, the server reads its dates, and only Save writes the row. Cancel
// discards the file, but a closed tab cannot, and the file states a person's
// pay. A day is enough grace, because upload and save are one sitting.
//
// The ceiling is the resumes sweep's rule: many unsaved contracts in one night
// is a sign the rows or the paths changed shape, so the run deletes nothing and
// fails, naming the count, for a person to read. Each file goes through
// discardContractUpload, which reads the rows again just before it removes, so
// a contract saved while the sweep runs is kept.
//
// The run's record names counts and errors, never a path.

const ROUTINE_ID = "/api/cron/contracts-sweep/";
const GRACE_MS = 24 * 60 * 60 * 1000;
/** More unsaved files than this in one run deletes nothing; see above. */
const MAX_REMOVALS = 20;

async function handler(_req: Request) {
  const report = { stored: 0, unsaved: 0, removed: 0, failed: [] as string[] };
  try {
    const { stored, unsaved } = await unsavedContractUploads(Date.now() - GRACE_MS);
    report.stored = stored;
    report.unsaved = unsaved.length;
    if (unsaved.length > MAX_REMOVALS) {
      report.failed.push(`${unsaved.length} unsaved contracts is more than the ${MAX_REMOVALS} one run may delete; nothing was deleted`);
    } else {
      for (const { teamMemberId, path } of unsaved) {
        const gone = await discardContractUpload(teamMemberId, path);
        if (gone.ok) report.removed += 1;
        else report.failed.push(gone.error);
      }
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("[contracts-sweep]", message);
    report.failed.push(message);
  }
  return routineResult({ status: "ok", ...report, failures: failuresFrom(report.failed, "sweep", "Contract sweep") });
}

export const GET = (req: Request) => withRoutineRun(ROUTINE_ID, req, handler, "vercel", { stepSeconds: 60 });
