import { describe, expect, it } from "vitest";
import { kitPosts, kitSteps, kitText } from "./campaign-kit";
import type { CalendarChannel, CalendarStatus } from "./marketing-calendar-shared";

const post = (title: string, channel: CalendarChannel, publishDate: string | null, status: CalendarStatus = "drafted") => ({ title, channel, publishDate, status });

describe("kitPosts", () => {
  it("keeps the posts posted by hand, in the order they go out", () => {
    const posts = kitPosts([
      post("undated", "linkedin", null),
      post("x", "twitter", "2026-12-12"),
      post("blog", "blog", "2026-12-09"),
      post("email", "email", "2026-12-10"),
      post("personal", "linkedin", "2026-12-10"),
      post("company", "linkedin", "2026-12-10", "published"),
      post("dropped", "facebook", "2026-12-10", "skipped"),
      post("short", "youtube_short", "2026-12-11"),
      post("video", "youtube", "2026-12-09"),
    ]);
    expect(posts.map((p) => p.title)).toEqual(["video", "company", "personal", "short", "x", "undated"]);
  });
});

describe("kitText", () => {
  it("takes the first-comment marker out of the text and reports it", () => {
    expect(kitText("What game are you in? [Link in first comment]", null)).toEqual({ text: "What game are you in?", linkInComment: true });
    expect(kitText("One.\n\n[link in the first comment]\n", null)).toEqual({ text: "One.", linkInComment: true });
  });
  it("leaves every other post as written", () => {
    expect(kitText("Read it: https://example.com/a\n\n#AI\n", null)).toEqual({ text: "Read it: https://example.com/a\n\n#AI", linkInComment: false });
    expect(kitText(null, null)).toEqual({ text: "", linkInComment: false });
  });
  it("corrects a link to the blog's earlier slug, and no other link", () => {
    const blog = "https://example.com/post/write-my-strategy-in-one-afternoon/";
    expect(kitText("Read https://example.com/post/write-my-strategy/ now", blog).text).toBe(`Read ${blog} now`);
    for (const other of [blog, "https://example.com/post/another-post/", "https://other.com/post/write-my-strategy/", `${blog}?utm_source=x`]) {
      expect(kitText(`Read ${other}`, blog).text).toBe(`Read ${other}`);
    }
  });
});

describe("kitSteps", () => {
  it("names the file's place and where the link goes on the platform", () => {
    expect(kitSteps("linkedin", "pdf", false)).toBe("Paste the text and add the PDF as a document.");
    expect(kitSteps("facebook", "zip", true)).toBe("Paste the text and add the images in order. Then put the blog link in the first comment.");
    expect(kitSteps("twitter", "image", true)).toBe("Paste the text and add the image. Then put the blog link in the first reply.");
    expect(kitSteps("youtube_short", "none", false)).toMatch(/^Record the Short/);
  });
});
