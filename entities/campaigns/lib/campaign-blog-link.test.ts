import { describe, expect, it } from "vitest";
import { campaignBlogLink } from "./campaign-blog-link";

const blog = { channel: "blog" as const, status: "scheduled" as const, postedUrl: null, seoMd: "**Slug:** how-to-give-ai-context" };
const liveUrl = "https://ai-officer.com/post/live-one/";

describe("campaignBlogLink", () => {
  it("gives the live post's own URL, ahead of an unpublished one", () => {
    const live = { ...blog, status: "published" as const, postedUrl: liveUrl };
    expect(campaignBlogLink([blog, live], "ai-officer")).toEqual({ url: liveUrl, live: true });
  });

  it("gives the URL a scheduled post will have, marked not live", () => {
    expect(campaignBlogLink([blog], "ai-officer")).toEqual({ url: "https://ai-officer.com/post/how-to-give-ai-context/", live: false });
  });

  it("does not call a published post live before its URL has answered", () => {
    expect(campaignBlogLink([{ ...blog, status: "published" }], "ai-officer")?.live).toBe(false);
  });

  it("never takes another channel's posted URL or a skipped blog", () => {
    const linkedin = { ...blog, channel: "linkedin" as const, status: "published" as const, postedUrl: "https://linkedin.com/x" };
    expect(campaignBlogLink([linkedin, { ...blog, status: "skipped" }], "ai-officer")).toBeNull();
  });

  it("is null with no slug or no site for the brand", () => {
    expect(campaignBlogLink([{ ...blog, seoMd: null }], "ai-officer")).toBeNull();
    expect(campaignBlogLink([blog], null)).toBeNull();
  });
});
