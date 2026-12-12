// The email schedule: every send that is planned or has happened, as one list
// of dated items the calendar can draw. Broadcasts are actual rows; series
// sends are projected from the series' weekly moments and never stored, so the
// calendar always agrees with the series editor. Pure functions here; the
// reads live in email-schedule.ts.
import { nextSendInstant } from "./send-window";

// Where a day boundary falls for the calendar. Company time, so "Wednesday's
// sends" means the same thing to everyone reading the page.
export const SCHEDULE_ZONE = "Asia/Ho_Chi_Minh";

export type ScheduleKind = "broadcast" | "series" | "personal" | "post";

// A broadcast carries its own status; a projected series send is either still
// ahead of its draft moment (projected) or past it with no issue opened
// (unwritten), which is the gap to see before the send day.
export type ScheduleStatus = "draft" | "approved" | "sending" | "sent" | "cancelled" | "missed" | "projected" | "unwritten";

// A personal agent's messages on one day, drawn as one chip with the head
// count: sent ones on the day they went, approved ones on the day they will.
export function personalItems(rows: { agentId: string; agentName: string; brandName: string | null; status: "approved" | "sent"; at: string }[]): ScheduleItem[] {
  const byKey = new Map<string, { agentId: string; agentName: string; brandName: string | null; status: "approved" | "sent"; day: string; time: string; at: string; count: number }>();
  for (const r of rows) {
    const { day, time } = dayAndTime(new Date(r.at));
    const key = `${r.agentId}:${day}:${r.status}`;
    const cur = byKey.get(key);
    if (cur) {
      cur.count += 1;
      if (r.at < cur.at) Object.assign(cur, { at: r.at, time });
    } else byKey.set(key, { ...r, day, time, count: 1 });
  }
  return [...byKey.values()].map((g) => ({
    key: `personal:${g.agentId}:${g.day}:${g.status}`,
    kind: "personal",
    status: g.status,
    title: `${g.agentName}, ${g.count} ${g.count === 1 ? "person" : "people"}`,
    brandName: g.brandName,
    at: g.at,
    day: g.day,
    time: g.time,
    href: `/admin/revenue/marketing/personal/${g.agentId}`,
  }));
}

export type ScheduleItem = {
  key: string;
  kind: ScheduleKind;
  status: ScheduleStatus;
  title: string;
  brandName: string | null;
  // The send instant, ISO. Sent broadcasts carry their sent time.
  at: string;
  // YYYY-MM-DD and HH:mm in SCHEDULE_ZONE, for placement and the chip label.
  day: string;
  time: string;
  href: string;
  // The channel the item goes out on; emails leave it out. A post carries its
  // brand id and campaign so the page can filter by them.
  channel?: string;
  brandId?: string | null;
  campaignId?: string | null;
  campaignName?: string | null;
  // A post's opening words, and its lead image once drawn.
  excerpt?: string | null;
  imageUrl?: string | null;
};

// A marketing post (blog, social, YouTube) on its publish date, as one chip.
// Posts have a day but no send time. Its status reads in the email words the
// legend already uses: an idea or draft is Draft, approved or scheduled is
// Approved, published is Sent. It links to its campaign's kit, where every
// post of the campaign sits ready to copy, or to the calendar when it has none.
export type PostRow = {
  id: string;
  title: string;
  channel: string;
  status: string;
  publishDate: string;
  brandId: string | null;
  brandName: string | null;
  campaignId: string | null;
  campaignName: string | null;
  copyMd?: string | null;
  imageUrl?: string | null;
};

// The first line of a post that is not blank, cut to a card's length.
export function opening(copy: string | null | undefined): string | null {
  const line = (copy ?? "").split("\n").map((l) => l.replace(/^[#>*\s-]+/, "").trim()).find(Boolean);
  if (!line) return null;
  return line.length > 140 ? `${line.slice(0, 137)}...` : line;
}

const POST_STATUS: Record<string, ScheduleStatus> = { idea: "draft", drafted: "draft", approved: "approved", scheduled: "approved", published: "sent" };

export function postItems(rows: PostRow[]): ScheduleItem[] {
  return rows
    .filter((r) => r.status in POST_STATUS)
    .map((r) => ({
      key: `post:${r.id}`,
      kind: "post",
      status: POST_STATUS[r.status],
      title: r.title,
      brandName: r.brandName,
      at: `${r.publishDate}T00:00:00+07:00`,
      day: r.publishDate,
      time: "",
      href: r.campaignId ? `/admin/revenue/marketing/campaigns/${r.campaignId}/kit` : "/admin/revenue/marketing/calendar",
      channel: r.channel,
      brandId: r.brandId,
      campaignId: r.campaignId,
      campaignName: r.campaignName,
      excerpt: opening(r.copyMd),
      imageUrl: r.imageUrl ?? null,
    }));
}

const pad2 = (n: number) => String(n).padStart(2, "0");

export function dayAndTime(at: Date, zone: string = SCHEDULE_ZONE): { day: string; time: string } {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: zone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).formatToParts(at);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return { day: `${get("year")}-${get("month")}-${get("day")}`, time: `${pad2(Number(get("hour")))}:${get("minute")}` };
}

export type SeriesMoments = {
  id: string;
  name: string;
  brandName: string | null;
  timeZone: string;
  draftWeekday: number;
  draftHour: number;
  sendWeekday: number;
  sendHour: number;
};

const WEEK_MS = 7 * 86_400_000;

// The series' send moments from `now` for `weeks` weeks, minus the ones an
// issue already exists for (those show as the issue's own broadcast chip).
// `issueSendAts` holds the ISO scheduled_at of every issue the series has
// opened, which is the same key the series cron dedupes on.
export function projectSeriesSends(
  series: SeriesMoments,
  issueSendAts: Set<string>,
  now: Date,
  weeks = 8,
): ScheduleItem[] {
  const items: ScheduleItem[] = [];
  let from = now;
  for (let i = 0; i < weeks; i++) {
    const sendAt = nextSendInstant({ weekday: series.sendWeekday, hour: series.sendHour }, series.timeZone, from);
    from = sendAt;
    if (issueSendAts.has(sendAt.toISOString())) continue;
    // The draft moment that belongs to this send: the last one before it.
    const draftAt = nextSendInstant({ weekday: series.draftWeekday, hour: series.draftHour }, series.timeZone, new Date(sendAt.getTime() - WEEK_MS));
    const status: ScheduleStatus = draftAt.getTime() <= now.getTime() ? "unwritten" : "projected";
    const { day, time } = dayAndTime(sendAt);
    items.push({
      key: `series:${series.id}:${sendAt.toISOString()}`,
      kind: "series",
      status,
      title: series.name,
      brandName: series.brandName,
      at: sendAt.toISOString(),
      day,
      time,
      href: `/admin/revenue/marketing/recurring/${series.id}`,
    });
  }
  return items;
}
