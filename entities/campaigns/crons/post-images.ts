import { routineResult, withRoutineRun } from "@/kernel/audit/routine-runs";
import { saigonToday } from "@/kernel/config/dates";
import { failureOf, notify, type NotifyResult } from "@/kernel/messaging/router";
import { makeMissingImages } from "@/entities/campaigns/lib/missing-images";

/**
 * The Vercel cron schedule this routine runs on. Declared here, beside the
 * routine, and written into vercel.json by scripts/gen-deployment.mjs for the
 * entities a deployment installs — an entity left out takes its crons with it.
 * Read as text by the generator, so nothing imports it.
 * @generator
 */
export const schedule = "*/15 * * * *";

/**
 * What Settings -> Agents says about this routine (Y.14). Read as text by
 * scripts/gen-deployment.mjs into kernel/audit/automations.json, so it keeps
 * one literal shape: double-quoted strings and arrays of them, nothing computed.
 * @generator
 */
export const automation = {
  name: "Post images",
  description: "Every 15 minutes. Makes the images of any upcoming social post that has text and none, whoever drafted it. When a post's own images cannot be made it takes the campaign's blog hero, and the Revenue chat is told.",
  content: ["Social posts", "Post images"],
  apps: ["Supabase", "Claude", "Lark"],
};

// Told once per post: one on the hero leaves the list, and one still without an
// image is named once a day until someone fixes it.
async function handler() {
  const run = await makeMissingImages();
  const failures = run.stuck.map((p) => ({ subject: p.title, step: "images", error: p.reason }));
  const tell = async (posts: { id: string; title: string; reason: string }[], head: string, key: string) => {
    for (const p of posts) {
      const told: NotifyResult = await notify({
        kind: "campaigns.agent-run",
        to: { chat: "revenue" },
        message: `${head}: ${p.title}. ${p.reason}`,
        dedupeKey: `campaigns:post-images:${key}:${p.id}:${saigonToday()}`,
      }).catch((err: unknown) => ({ status: "failed" as const, error: err instanceof Error ? err.message : String(err) }));
      failures.push(...failureOf(told, "Revenue chat", "notify"));
    }
  };
  await tell(run.hero, "Post images: used the blog hero, so make this post's own images from its page", "hero");
  await tell(run.stuck, "Post images: this post still has no image", "stuck");

  return routineResult({
    status: run.missing === 0 ? "skipped" : "ok",
    reason: run.missing === 0 ? "every upcoming post has images" : undefined,
    ok: true,
    missing: run.missing,
    made: run.made.length,
    hero: run.hero.length,
    stuck: run.stuck.length,
    deferred: run.deferred,
    details: { made: run.made, hero: run.hero },
    failures,
  });
}

// Every scheduled run is recorded in company_os.routine_runs (Settings -> Agents).
export const GET = (req: Request) => withRoutineRun("/api/cron/post-images/", req, handler);
