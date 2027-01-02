import { brandNames } from "@/entities/contacts";
import { listBroadcasts, type BroadcastRow } from "./broadcasts";
import { listSeries } from "./series";
import { dayAndTime, personalItems, postItems, projectSeriesSends, type ScheduleItem, type SeriesMoments } from "./email-schedule-shared";
import { listAgents } from "./personal/data";
import { companyOs } from "@/kernel/data/supabase";

// The reads behind the Schedule page: every broadcast with a moment on the
// calendar, plus each active series' sends projected forward. A draft with no
// scheduled moment has no day yet, so it is returned apart for the list under
// the calendar instead of being guessed onto one.

export type EmailSchedule = {
  items: ScheduleItem[];
  unscheduled: { id: string; name: string; brandName: string | null; createdAt: string }[];
  error?: string;
};

// The moment a broadcast belongs to on the calendar. Sent rows keep the time
// they went; an approved row with no schedule sends on the next cron tick, so
// its approval time is the closest honest answer.
function broadcastMoment(b: BroadcastRow): string | null {
  if (b.status === "sent" || b.status === "sending") return b.sentAt ?? b.scheduledAt ?? b.approvedAt;
  return b.scheduledAt ?? (b.status === "approved" ? b.approvedAt : null);
}

function broadcastItem(b: BroadcastRow, at: string): ScheduleItem {
  const { day, time } = dayAndTime(new Date(at));
  return {
    key: `broadcast:${b.id}`,
    kind: "broadcast",
    status: b.status,
    title: b.name,
    brandName: b.brandName,
    at,
    day,
    time,
    href: `/admin/revenue/marketing/broadcasts/${b.id}`,
  };
}

export async function getEmailSchedule(now: Date = new Date(), weeks = 8): Promise<EmailSchedule> {
  // Posts from three months back: enough to see what went out, without the
  // whole history.
  const since = new Date(now.getTime() - 90 * 86_400_000).toISOString().slice(0, 10);
  const [broadcasts, series, brands, agents, messages, posts] = await Promise.all([
    listBroadcasts(),
    listSeries(),
    brandNames(),
    listAgents(),
    // Personal messages with a moment on the calendar: sent ones and the
    // approved ones waiting for their send hour.
    companyOs.from("email_messages").select("agent_id, status, send_after, sent_at").in("status", ["approved", "sent"]).limit(5000),
    // Every dated marketing post that is not an email (emails are broadcasts above).
    companyOs.from("marketing_content")
      .select("id, title, channel, status, publish_date, brand_id, campaign_id, copy_md, image_url, marketing_campaigns(name)")
      .neq("channel", "email").neq("status", "skipped").not("publish_date", "is", null).gte("publish_date", since)
      .order("publish_date").limit(5000),
  ]);
  if (broadcasts.error) return { items: [], unscheduled: [], error: broadcasts.error };
  if (series.error) return { items: [], unscheduled: [], error: series.error };
  if (brands.error) return { items: [], unscheduled: [], error: brands.error.message };
  if (agents.error) return { items: [], unscheduled: [], error: agents.error };
  if (messages.error) return { items: [], unscheduled: [], error: messages.error.message };
  if (posts.error) return { items: [], unscheduled: [], error: posts.error.message };
  const brandName = new Map((brands.data ?? []).map((b) => [b.id, b.name]));

  const items: ScheduleItem[] = [];
  const unscheduled: EmailSchedule["unscheduled"] = [];
  // Every issue's scheduled moment by series, so a projected send that already
  // has its issue is not drawn twice.
  const issueSendAts = new Map<string, Set<string>>();
  for (const b of broadcasts.rows) {
    if (b.seriesId && b.scheduledAt) {
      const set = issueSendAts.get(b.seriesId) ?? new Set<string>();
      set.add(new Date(b.scheduledAt).toISOString());
      issueSendAts.set(b.seriesId, set);
    }
    const at = broadcastMoment(b);
    if (at) items.push(broadcastItem(b, at));
    else if (b.status === "draft") unscheduled.push({ id: b.id, name: b.name, brandName: b.brandName, createdAt: b.createdAt });
  }

  for (const s of series.rows) {
    if (!s.active) continue;
    const moments: SeriesMoments = {
      id: s.id,
      name: s.name,
      brandName: s.brandId ? (brandName.get(s.brandId) ?? null) : null,
      timeZone: s.timeZone,
      draftWeekday: s.draftWeekday,
      draftHour: s.draftHour,
      sendWeekday: s.sendWeekday,
      sendHour: s.sendHour,
    };
    items.push(...projectSeriesSends(moments, issueSendAts.get(s.id) ?? new Set(), now, weeks));
  }

  type PostDbRow = { id: string; title: string; channel: string; status: string; publish_date: string; brand_id: string | null; campaign_id: string | null; copy_md: string | null; image_url: string | null; marketing_campaigns: { name: string } | { name: string }[] | null };
  items.push(...postItems(((posts.data ?? []) as unknown as PostDbRow[]).map((p) => {
    const camp = Array.isArray(p.marketing_campaigns) ? p.marketing_campaigns[0] : p.marketing_campaigns;
    return {
      id: p.id, title: p.title, channel: p.channel, status: p.status, publishDate: p.publish_date,
      brandId: p.brand_id, brandName: p.brand_id ? (brandName.get(p.brand_id) ?? null) : null,
      campaignId: p.campaign_id, campaignName: camp?.name ?? null, copyMd: p.copy_md, imageUrl: p.image_url,
    };
  })));

  items.sort((a, b) => a.at.localeCompare(b.at));
  return { items, unscheduled };
}
