import { companyOs } from "@/kernel/data/supabase";
import { saigonToday } from "@/kernel/config/dates";
import { mustPagesIn, mustRows } from "@/kernel/data/read";
import { SET_CHANNELS } from "./image-router";
import { makePostImagesOrHero } from "./post-images";
import { isWriterStep } from "./writer/steps";

// No upcoming social post is left without images, however it was drafted: by a writer
// run (one that publishes on approval never reaches the channels step that
// makes them), by Draft all, or by hand. The post-images routine calls this
// every 15 minutes. It sits outside the writer, so a post waiting on its images
// never holds a run, and a run that stopped never holds its posts' images.

export type MissingImagesRun = {
  missing: number;
  made: string[];
  /** Posts given the blog's hero because their own set could not be made. */
  hero: { id: string; title: string; reason: string }[];
  /** Posts still without an image: no set, and no hero to fall back on. */
  stuck: { id: string; title: string; reason: string }[];
  /** Left for the next run, out of time. */
  deferred: number;
};

// A post takes about 30 seconds, and up to four times that when its words are
// retried. None starts after this, so the last one ends inside the route's 300.
const START_BEFORE_MS = 150_000;

type Row = {
  id: string;
  title: string;
  channel: string;
  copy_md: string | null;
  publish_date: string | null;
  campaign_id: string | null;
  marketing_campaigns: { status: string; writer_step: string | null; writer_error: string | null } | null;
};

type Blog = { campaign_id: string; image_url: string | null; publish_date: string | null };

// A run still moving may rewrite the post; its images wait until it parks,
// finishes or stops.
function settled(c: Row["marketing_campaigns"]): boolean {
  if (!c) return true;
  return c.status !== "archived" && (!isWriterStep(c.writer_step) || c.writer_error !== null);
}

export async function makeMissingImages(now: () => number = Date.now): Promise<MissingImagesRun> {
  const began = now();
  const res = await companyOs
    .from("marketing_content")
    .select("id, title, channel, copy_md, publish_date, campaign_id, marketing_campaigns(status, writer_step, writer_error)")
    .in("channel", SET_CHANNELS)
    .in("status", ["drafted", "approved", "scheduled"])
    .is("image_url", null)
    .order("publish_date", { ascending: false, nullsFirst: false });
  const written = (mustRows(res, "[campaigns] posts without images") as Row[]).filter((r) => r.copy_md?.trim() && settled(r.marketing_campaigns));
  const campaignIds = [...new Set(written.flatMap((r) => (r.campaign_id ? [r.campaign_id] : [])))];
  const blogs = await mustPagesIn<Blog>(campaignIds, "[campaigns] blogs of posts without images", (ids, from, to) =>
    companyOs.from("marketing_content").select("campaign_id, image_url, publish_date")
      .eq("channel", "blog").neq("status", "skipped")
      .in("campaign_id", ids).order("id").range(from, to),
  );
  const blogOf = (r: Row) => blogs.find((b) => b.campaign_id === r.campaign_id);
  const heroOf = (r: Row) => blogOf(r)?.image_url ?? null;

  // Only posts still to come (Dave, 2026-12-07): the post's own date or its
  // blog's is today or later. A blog moved to a later date leaves its social
  // posts on their old dates, and they still go out after it.
  const today = saigonToday();
  const rows = written.filter((r) => [r.publish_date, blogOf(r)?.publish_date].some((d) => d && d >= today));
  const run: MissingImagesRun = { missing: rows.length, made: [], hero: [], stuck: [], deferred: 0 };

  // Posts with a hero to fall back on always leave the list, so they go first:
  // one that can only fail never uses up the time of one that cannot.
  const queue = [...rows.filter((r) => heroOf(r)), ...rows.filter((r) => !heroOf(r))];
  for (const [i, r] of queue.entries()) {
    if (now() - began > START_BEFORE_MS) {
      run.deferred = queue.length - i;
      break;
    }
    const img = await makePostImagesOrHero({ id: r.id, channel: r.channel }, heroOf(r), { createdBy: "post-images" });
    if (!img.ok) run.stuck.push({ id: r.id, title: r.title, reason: img.error });
    else if (img.heroBecause) run.hero.push({ id: r.id, title: r.title, reason: img.heroBecause });
    else run.made.push(r.title);
  }
  return run;
}
