import { addDays, businessDate, saigonInstant } from "@/kernel/config/dates";
import { mustPages, mustPagesIn } from "@/kernel/data/read";
import { peopleOnRecord } from "@/kernel/identity/team-people";
import { isOpenStage, isWonStage, type KindKey, type StageKey } from "../lib/profile";
import { monthSoFar } from "../lib/rules/month-so-far";
import { myWeek, type LoggedActivity, type MyWeek } from "../lib/rules/my-week";
import { isLate } from "../lib/rules/row-next";
import { stalled } from "../lib/rules/stalled";
import { salesDb } from "./db";
import { holidaysAround } from "./follow-ups";
import { opportunitiesOn, opportunityRows } from "./opportunities";
import type { SalesPipeline } from "./pipeline";
import { withHistory } from "./stage-history";
import { subjectLine, subjectsById } from "./subjects";
import { targetsFor, type KindTargets } from "./targets";

// How the month is going, for each kind the company sells: won against its
// target, how many reached each stage the profile counts, and what is open or
// has gone quiet. It counts the work, never a person: no figure here is one
// person's, and the only week shown is the viewer's own, to themselves.

export type KindProgress = {
  /** The days this month one was won, earliest first. */
  wonOn: string[];
  days: ReturnType<typeof monthSoFar>;
  /** How many reached each counted stage this month. */
  reached: Record<StageKey, number>;
  targets: KindTargets;
  open: number;
  stalled: number;
};
export type RecentWin = { dealId: string; on: string; subject: string; kind: KindKey; owner: string | null; source: string | null };
export type Progress = { kinds: Record<KindKey, KindProgress>; wins: RecentWin[] };

const WINS_SHOWN = 5;

export async function loadProgress(pipeline: SalesPipeline, today: string): Promise<Progress> {
  const { profile } = pipeline;
  const month = today.slice(0, 7);
  const [all, targets] = await Promise.all([opportunitiesOn(pipeline), targetsFor(pipeline, month)]);
  const won = all.flatMap((o) => (isWonStage(profile, o.stage.key) && o.closedAt ? [{ o, on: businessDate(o.closedAt), at: Date.parse(o.closedAt) }] : [])).sort((a, b) => b.at - a.at);
  // Nothing that has not moved this month can have reached a stage in it, so only the rest need their history read.
  const moved = await withHistory(profile.countedStages.length > 0 ? all.filter((o) => businessDate(o.details.stage_entered_at) >= `${month}-01`) : []);

  const kinds = Object.fromEntries(
    profile.kinds.map(({ key }): [KindKey, KindProgress] => {
      const wonOn = won.flatMap((w) => (w.o.kind === key && w.on.startsWith(month) ? [w.on] : [])).sort();
      const open = all.filter((o) => o.kind === key && isOpenStage(profile, o.stage.key));
      const quiet = open.filter((o) => stalled({ stage: o.stage.key, stageEnteredAt: o.details.stage_entered_at, lastActivityAt: o.details.last_activity_at }, profile, today).stalled);
      const reached = Object.fromEntries(profile.countedStages.map((stage) => [stage, moved.filter((o) => o.kind === key && o.reached[stage]?.startsWith(month)).length]));
      return [key, { wonOn, days: monthSoFar(wonOn, targets[key].won, today), reached, targets: targets[key], open: open.length, stalled: quiet.length }];
    }),
  );

  const recent = won.slice(0, WINS_SHOWN);
  const [subjects, owners] = await Promise.all([subjectsById(recent.map((w) => w.o.subjectId)), peopleOnRecord(recent.flatMap((w) => (w.o.ownerId ? [w.o.ownerId] : [])))]);
  const wins = recent.flatMap(({ o, on }): RecentWin[] => {
    const subject = subjects.get(o.subjectId);
    return subject ? [{ dealId: o.dealId, on, subject: subjectLine(subject), kind: o.kind, owner: o.ownerId ? (owners.get(o.ownerId)?.name ?? null) : null, source: o.details.source }] : [];
  });
  return { kinds, wins };
}

const STREAK_DAYS_READ = 28;

/** The viewer's own week. Ask it only for the person who will see it. */
export async function loadMyWeek(pipeline: SalesPipeline, viewerId: string, today: string): Promise<MyWeek> {
  const { profile } = pipeline;
  const since = addDays(today, -(STREAK_DAYS_READ - 1));
  const [all, holidays, logged] = await Promise.all([
    opportunitiesOn(pipeline),
    holidaysAround(today),
    mustPages<{ deal_id: string }>("[sales] what the viewer logged", (from, to) =>
      salesDb.from("sales_activity").select("deal_id").eq("logged_by", viewerId).gte("occurred_at", saigonInstant(since, "00:00")).order("id").range(from, to),
    ),
  ]);
  const theirs = all.filter((o) => o.ownerId === viewerId && isOpenStage(profile, o.stage.key));
  const late = (await opportunityRows(theirs, today, holidays)).filter((r) => isLate(r, profile, today)).length;

  const here = new Set(all.map((o) => o.dealId));
  type Row = { deal_id: string; kind: LoggedActivity["kind"]; follow_up_on: string | null; logged_by: string | null; occurred_at: string };
  // Everyone's lines on those opportunities, since the date a follow-up was late by may be one somebody else set.
  const rows = await mustPagesIn<Row>([...new Set(logged.map((r) => r.deal_id))].filter((id) => here.has(id)), "[sales] activity on the viewer's opportunities", (slice, from, to) =>
    salesDb.from("sales_activity").select("deal_id, kind, follow_up_on, logged_by, occurred_at").in("deal_id", slice).order("id").range(from, to),
  );
  const activity = rows.map((r): LoggedActivity => ({ dealId: r.deal_id, kind: r.kind, on: businessDate(r.occurred_at), at: r.occurred_at, followUpOn: r.follow_up_on, mine: r.logged_by === viewerId }));
  return myWeek(activity, late, today, since);
}
