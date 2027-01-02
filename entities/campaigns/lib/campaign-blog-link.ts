import type { CalendarEntryRow } from "./marketing-calendar-shared";
import { parseSeoMd } from "./seo";
import { siteForBrandSlug } from "./brand-sites";

// The campaign's primary blog link, shown on every asset page so whoever posts
// the LinkedIn or Facebook version can copy it. A live post gives the URL it
// answered at. Before that, the URL is the one publishBlogAsset will use (the
// brand's site plus the SEO plan's slug), marked not live so nobody posts it
// early by mistake.

export type CampaignBlogLink = { url: string; live: boolean };

type BlogFields = Pick<CalendarEntryRow, "channel" | "status" | "postedUrl" | "seoMd">;

/** Null when the campaign has no blog post, or its post has no slug or site yet. */
export function campaignBlogLink(entries: BlogFields[], brandSlug: string | null): CampaignBlogLink | null {
  const blogs = entries.filter((e) => e.channel === "blog" && e.status !== "skipped");
  const live = blogs.find((e) => e.status === "published" && e.postedUrl);
  if (live?.postedUrl) return { url: live.postedUrl, live: true };

  const site = siteForBrandSlug(brandSlug);
  if (!site?.domain || !site.blogEnabled) return null;
  for (const blog of blogs) {
    const { slug } = parseSeoMd(blog.seoMd);
    if (slug) return { url: `${site.domain}/post/${slug}/`, live: false };
  }
  return null;
}
