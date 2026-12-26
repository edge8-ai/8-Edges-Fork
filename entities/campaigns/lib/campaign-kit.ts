import { CHANNELS, type CalendarEntryRow } from "./marketing-calendar-shared";
import { SET_CHANNELS } from "./image-router";
import type { PostBundle } from "./ready-to-post";

// The campaign kit: every social post of one campaign on one page, in the order
// it goes out, each with its images, its text and how to post it. This module
// decides the order, the text to paste and the instruction. Pure and free of
// server imports.

// The channels a kit lists: the social posts with image sets, and the YouTube
// video and Shorts, which are recorded and uploaded by hand.
const KIT_CHANNELS: readonly string[] = [...SET_CHANNELS, "youtube", "youtube_short"];

/** The campaign's posts someone posts by hand, earliest first; undated ones last. */
export function kitPosts<T extends Pick<CalendarEntryRow, "channel" | "status" | "publishDate" | "title">>(entries: T[]): T[] {
  const order = (e: T) => CHANNELS.findIndex((c) => c.id === e.channel);
  return entries
    .filter((e) => KIT_CHANNELS.includes(e.channel) && e.status !== "skipped")
    .sort((a, b) => (a.publishDate ?? "9999").localeCompare(b.publishDate ?? "9999") || order(a) - order(b) || a.title.localeCompare(b.title));
}

// The brand profiles have the writer end a post with this marker when its link
// goes in the first comment. It is a note to whoever posts, never text to paste.
const COMMENT_MARKER = /[ \t]*\[link in (?:the )?first comment\]/gi;

// The social posts are drafted before the blog's final slug is chosen, so a post
// can link to a shorter or longer slug of the same post, which answers 404. Such
// a link becomes the blog's own; a link to any other post is left alone.
function withBlogLink(copy: string, blogUrl: string | null): string {
  const at = blogUrl?.indexOf("/post/") ?? -1;
  if (!blogUrl || at < 0) return copy;
  const base = blogUrl.slice(0, at + "/post/".length);
  const slug = blogUrl.slice(base.length).replace(/\/.*$/, "");
  return copy.replace(/https?:\/\/[^\s)\]]+?\/post\/([a-z0-9-]+)\/?/g, (link, found: string) =>
    link.startsWith(base) && found !== slug && (slug.startsWith(`${found}-`) || found.startsWith(`${slug}-`)) ? blogUrl : link,
  );
}

/** The text to paste, and whether the blog link goes in the first comment. */
export function kitText(copyMd: string | null, blogUrl: string | null): { text: string; linkInComment: boolean } {
  const copy = withBlogLink(copyMd ?? "", blogUrl);
  const text = copy.replace(COMMENT_MARKER, "").trim();
  return { text, linkInComment: text !== copy.trim() };
}

/** How to post it, in the order the person does it. */
export function kitSteps(channel: string, bundle: PostBundle["kind"], linkInComment: boolean): string {
  if (channel === "youtube") return "Record the video from this script, upload it to YouTube and put the blog link in the description.";
  if (channel === "youtube_short") return "Record the Short (vertical, under 60 seconds) from this script and upload it to YouTube.";
  const media = {
    none: "This post has no images yet.",
    pdf: "Paste the text and add the PDF as a document.",
    zip: "Paste the text and add the images in order.",
    image: "Paste the text and add the image.",
  }[bundle];
  if (!linkInComment || bundle === "none") return media;
  return `${media} Then put the blog link in the first ${channel === "twitter" ? "reply" : "comment"}.`;
}
