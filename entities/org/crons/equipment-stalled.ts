import { NextResponse } from "next/server";
import { routineResult, withRoutineRun } from "@/kernel/audit/routine-runs";
import { saigonToday } from "@/kernel/config/dates";
import { sendStalledDigest } from "@/entities/org/lib/equipment-purchases";

/**
 * The Vercel cron schedule this routine runs on. Declared here, beside the
 * routine, and written into vercel.json by scripts/gen-deployment.mjs for the
 * entities a deployment installs. Read as text by the generator.
 * @generator
 */
// Mondays 02:00 UTC: 09:00 in Saigon, when the working window opens.
export const schedule = "0 2 * * 1";

/**
 * What Settings -> Agents says about this routine (Y.14). Read as text by
 * scripts/gen-deployment.mjs into kernel/audit/automations.json, so it keeps
 * one literal shape: double-quoted strings and arrays of them, nothing computed.
 * @generator
 */
export const automation = {
  name: "Equipment stalled requests",
  description: "Mondays at 09:00 +07. One Lark message to the equipment approver listing every request waiting more than 3 working days for a decision, approved and not ordered after 5 working days, ordered and not delivered after 14 days, or delivered without its red invoice 14 days after ordering. Nothing is sent when nothing is stalled.",
  content: ["Equipment requests"],
  apps: ["Supabase", "Lark"],
};

// Vercel cron: Mondays (Dave, 2026-11-28). The approver hears about every
// stalled request in one message; the thresholds are in
// lib/equipment-purchase-rules.ts.

const ROUTINE_ID = "/api/cron/equipment-stalled/";

async function handler(_req: Request) {
  try {
    const report = await sendStalledDigest(saigonToday());
    const nothing = report.stalled === 0;
    return routineResult({
      status: nothing ? "skipped" : "ok",
      ...(nothing ? { reason: "no equipment request has stalled" } : {}),
      stalled: report.stalled,
      sent: report.sent,
      failures: report.failed.map((f) => ({ subject: f.subject, step: "send stalled list", error: f.error })),
    });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}

export const GET = (req: Request) => withRoutineRun(ROUTINE_ID, req, handler, "vercel", { stepSeconds: 60 });
