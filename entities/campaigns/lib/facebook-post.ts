// Server-only. Publishing one post to a Facebook Page we own, through Meta's
// own Graph API, and recording it on the marketing calendar. The Edge8
// connector's held post_to_facebook runs it after its hold.
//
// The caller names the Page and hands over a system user's token; a Page token
// is asked for on every post and never stored. Everything is published by one
// final call to /feed: images are uploaded unpublished first, so a failure
// before that call leaves nothing on the Page.
//
// Nothing here retries. When Meta's answer to the final call is lost the post
// may be live, so the person is told to look at the Page first.
import { z } from "zod";
import { companyOs } from "@/kernel/data/supabase";
import { mustRows } from "@/kernel/data/read";
import type { Result } from "@/kernel/data/result";
import { recordAudit } from "@/kernel/audit/audit";
import { log } from "@/kernel/config/log";
import { saigonToday } from "@/kernel/config/dates";
import { getEntry, listBrands, type CalendarEntryRow } from "./marketing-calendar";
import { listAssetImages } from "./marketing-images";
import { setSlides } from "./visual/image-card";
import { refuseOutsideRealWorld } from "@/kernel/identity/practice-shared";

const GRAPH = "https://graph.facebook.com/v27.0";
const GRAPH_TIMEOUT_MS = 20_000;

/** A Page to post to, the brand whose calendar it belongs to, and the system user token that reaches it. */
export type FacebookPage = { pageId: string; brandSlug: string; token: string };
export type FacebookPost = { message: string; link: string | null; imageUrls: string[]; contentId: string | null };

const pageTokenAnswer = z.object({ access_token: z.string().min(1) });
const idAnswer = z.object({ id: z.string().min(1) });

/** Meta said no, in its own words. Any other failure leaves the outcome unknown. */
class GraphRefusal extends Error {}

async function graph<T>(path: string, token: string, answer: z.ZodType<T>, body?: Record<string, unknown>): Promise<T> {
  // Nothing reaches Facebook from the practice company.
  await refuseOutsideRealWorld("Facebook");
  const res = await fetch(`${GRAPH}/${path}`, {
    method: body ? "POST" : "GET",
    // In the header, never the address, so a logged URL carries no token.
    headers: { Authorization: `Bearer ${token}`, ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    cache: "no-store",
    signal: AbortSignal.timeout(GRAPH_TIMEOUT_MS),
  });
  const json: unknown = await res.json().catch(() => null);
  if (res.status >= 400 && res.status < 500) {
    const said = z.object({ error: z.object({ message: z.string() }) }).safeParse(json);
    throw new GraphRefusal(said.success ? said.data.error.message : `Meta answered ${res.status}`);
  }
  if (!res.ok) throw new Error(`Meta answered ${res.status}`);
  return answer.parse(json);
}

/** The brand whose calendar the Page's posts are on. Throws when it cannot be read, so a post is never matched to no brand. */
export async function facebookBrandId(slug: string): Promise<string> {
  const brand = (await listBrands()).find((b) => b.slug === slug);
  if (!brand) throw new Error(`[campaigns] no brand ${slug}`);
  return brand.id;
}

/** Why this calendar entry cannot be posted to the brand's Page, or null when it can. */
export function facebookEntryProblem(entry: Pick<CalendarEntryRow, "channel" | "brandId" | "status" | "postedUrl"> | null, brandId: string): string | null {
  if (!entry || entry.channel !== "facebook" || entry.brandId !== brandId) return "Not found among this Page's Facebook posts on the calendar.";
  if (entry.postedUrl || entry.status === "published") return "That post is already published.";
  if (entry.status === "skipped") return "That post is marked not doing on the calendar.";
  return null;
}

/** The images a calendar entry would post: every slide of its selected set, or its one image. */
export async function facebookEntryImages(entry: Pick<CalendarEntryRow, "id" | "imageUrl">): Promise<string[]> {
  const selected = (await listAssetImages(entry.id)).find((i) => i.isSelected);
  const slides = setSlides(selected?.card);
  if (slides?.length) return slides.map((s) => s.url);
  const one = selected?.url ?? entry.imageUrl;
  return one ? [one] : [];
}

/** Records a live post on the calendar. The post is already public, so a failure is logged and never reported as "not posted". */
async function recordOnCalendar(page: FacebookPage, post: FacebookPost, postedUrl: string, actorEmail: string): Promise<void> {
  try {
    const published = { status: "published", posted_url: postedUrl, copy_md: post.message };
    let id = post.contentId;
    if (id) {
      const rows = mustRows(await companyOs.from("marketing_content").update(published).eq("id", id).eq("channel", "facebook").select("id"), "[campaigns] facebook post");
      if (rows.length === 0) throw new Error("the calendar entry is gone");
    } else {
      const title = `Facebook: ${post.message.split("\n")[0].slice(0, 80)}`;
      const [row] = mustRows(
        await companyOs
          .from("marketing_content")
          .insert({ ...published, title, channel: "facebook", brand_id: await facebookBrandId(page.brandSlug), publish_date: saigonToday(), created_by: actorEmail })
          .select("id"),
        "[campaigns] facebook post",
      );
      id = row?.id ?? null;
    }
    await recordAudit({ table: "marketing_content", recordId: id ?? undefined, operation: post.contentId ? "update" : "insert", actor: actorEmail, context: { status: "published", posted: true, postedUrl } });
  } catch (e) {
    log("error", "facebook-post-not-recorded", { postedUrl, contentId: post.contentId, error: e instanceof Error ? e.message : String(e) });
  }
}

/** Publishes the post to the Page now, as the person named, and records it on the calendar. */
export async function publishFacebookPost(page: FacebookPage, post: FacebookPost, actorEmail: string): Promise<Result> {
  if (post.contentId) {
    // Read again at publish time: the entry may have been posted by hand during the hold.
    const problem = facebookEntryProblem(await getEntry(post.contentId), await facebookBrandId(page.brandSlug));
    if (problem) return { ok: false, error: problem };
  }

  let pageToken: string;
  const photos: string[] = [];
  try {
    pageToken = (await graph(`${page.pageId}?fields=access_token`, page.token, pageTokenAnswer)).access_token;
    for (const url of post.imageUrls) photos.push((await graph(`${page.pageId}/photos`, pageToken, idAnswer, { url, published: false })).id);
  } catch (e) {
    return { ok: false, error: `Nothing was posted. ${e instanceof Error ? e.message : "Meta could not be reached."}` };
  }

  let postId: string;
  try {
    postId = (
      await graph(`${page.pageId}/feed`, pageToken, idAnswer, {
        message: post.message,
        ...(post.link ? { link: post.link } : {}),
        ...(photos.length ? { attached_media: photos.map((id) => ({ media_fbid: id })) } : {}),
      })
    ).id;
  } catch (e) {
    if (e instanceof GraphRefusal) return { ok: false, error: `Nothing was posted. Meta refused it: ${e.message}` };
    return { ok: false, error: "Meta did not confirm the post, so it may be live. Look at the Page before trying again." };
  }

  // Meta names a Page post <page>_<post>.
  const [owner, number] = postId.split("_");
  await recordOnCalendar(page, post, number ? `https://www.facebook.com/${owner}/posts/${number}` : `https://www.facebook.com/${postId}`, actorEmail);
  return { ok: true };
}
