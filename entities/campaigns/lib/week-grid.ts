import { addDays } from "@/kernel/config/dates";
import type { ScheduleItem } from "./email-schedule-shared";

// The Campaigns page's week grid: one row per channel and account, one column
// per day. Pure and free of server imports, so the client page and the tests
// share it.
//
// The accounts are Dave's (2026-12-09): Edge8 posts only on LinkedIn, its
// company page; Dave posts on LinkedIn, Facebook and X. Every weekday a
// campaign covers takes one post per social row; the blog and the long YouTube
// video go out on its first day. Email has no slot rule yet, so it never shows
// a gap.

export type RowKey = "blog" | "linkedin-dave" | "linkedin-edge8" | "facebook" | "twitter" | "youtube" | "youtube_short" | "email";

export const ROWS: { key: RowKey; label: string; account: string; slot: "daily" | "first" | "none" }[] = [
  { key: "blog", label: "Blog", account: "edge8.ai", slot: "first" },
  { key: "linkedin-dave", label: "LinkedIn", account: "Dave", slot: "daily" },
  { key: "linkedin-edge8", label: "LinkedIn", account: "Edge8 page", slot: "daily" },
  { key: "facebook", label: "Facebook", account: "Dave", slot: "daily" },
  { key: "twitter", label: "X", account: "Dave", slot: "daily" },
  { key: "youtube", label: "YouTube", account: "Long video", slot: "first" },
  { key: "youtube_short", label: "YouTube Short", account: "Daily", slot: "daily" },
  { key: "email", label: "Email", account: "Newsletter", slot: "none" },
];

export const ROW_LABEL: Record<RowKey, string> = Object.fromEntries(
  ROWS.map((r) => [r.key, r.account === "Dave" || r.account === "Edge8 page" ? `${r.label} (${r.account === "Dave" ? "Dave" : "Edge8"})` : r.label]),
) as Record<RowKey, string>;

// A LinkedIn post is the Edge8 page's when its title says so ("Edge8 LinkedIn",
// "Edge8 company LinkedIn", "Company LinkedIn"); every other one is Dave's.
export function rowOf(item: ScheduleItem): RowKey | null {
  if (item.kind === "personal") return null;
  return rowOfPost(item.channel ?? "email", item.title);
}

/** The row of a post on `channel` titled `title`. */
export function rowOfPost(channel: string, title: string): RowKey | null {
  if (channel === "linkedin") return /edge8 (company )?linkedin|company linkedin/i.test(title) ? "linkedin-edge8" : "linkedin-dave";
  return (ROWS.some((r) => r.key === channel) ? channel : null) as RowKey | null;
}

// "Day 2 of 5 · It's all inside the building · Dave LinkedIn": the day's angle
// and the short name a cell shows. Any other title is shown whole.
const DAY_TITLE = /^Day (\d+) of (\d+) · (.+?) · .+$/;
export function dayAngle(title: string): { day: number; of: number; angle: string } | null {
  const m = DAY_TITLE.exec(title);
  return m ? { day: Number(m[1]), of: Number(m[2]), angle: m[3] } : null;
}

const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const dayLabel = (iso: string) => {
  const d = new Date(`${iso}T00:00:00`);
  return `${DOW[d.getDay()]} ${d.getDate()}`;
};
export const dateLabel = (iso: string) => {
  const d = new Date(`${iso}T00:00:00`);
  return `${DOW[d.getDay()]} ${d.getDate()} ${MON[d.getMonth()]}`;
};

export function mondayOf(iso: string): string {
  return addDays(iso, -((new Date(`${iso}T00:00:00`).getDay() + 6) % 7));
}

export function weekDays(monday: string): string[] {
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i));
}

const isWeekday = (iso: string) => {
  const d = new Date(`${iso}T00:00:00`).getDay();
  return d !== 0 && d !== 6;
};

type Span = { id: string; startsOn: string | null; endsOn: string | null };

/** The weekdays a campaign covers, start to end (a campaign with no end runs its start day only). */
export function campaignDays(c: Span): string[] {
  if (!c.startsOn) return [];
  const end = c.endsOn && c.endsOn >= c.startsOn ? c.endsOn : c.startsOn;
  const days: string[] = [];
  for (let d = c.startsOn; d <= end; d = addDays(d, 1)) if (isWeekday(d)) days.push(d);
  return days;
}

/** Every row and day a campaign owes a post on. */
export function expectedSlots(c: Span): { row: RowKey; day: string }[] {
  const days = campaignDays(c);
  return ROWS.flatMap((r) =>
    r.slot === "daily" ? days.map((day) => ({ row: r.key, day })) : r.slot === "first" && days[0] ? [{ row: r.key, day: days[0] }] : [],
  );
}

/** The slots of a campaign with no post in them. A post on any date counts for its own row and day only. */
export function gapsOf(c: Span, items: ScheduleItem[]): { row: RowKey; day: string }[] {
  const filled = new Set(items.filter((i) => i.campaignId === c.id).map((i) => `${rowOf(i)}|${i.day}`));
  return expectedSlots(c).filter((s) => !filled.has(`${s.row}|${s.day}`));
}

/** Drafted, approved and posted counts of a campaign's posts, and its owed slots. */
export function campaignCounts(c: Span, items: ScheduleItem[]) {
  const own = items.filter((i) => i.campaignId === c.id && rowOf(i));
  return {
    expected: expectedSlots(c).length,
    drafted: own.filter((i) => i.status === "draft").length,
    approved: own.filter((i) => i.status === "approved").length,
    posted: own.filter((i) => i.status === "sent").length,
    gaps: gapsOf(c, items),
  };
}
