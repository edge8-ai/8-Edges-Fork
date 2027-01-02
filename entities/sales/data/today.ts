import { businessDate } from "@/kernel/config/dates";
import { isWonStage, type KindKey } from "../lib/profile";
import { covers, type Whose } from "../lib/rules/due";
import { followUpChoices, monthName, type FollowUpChoices } from "../lib/rules/follow-up-choices";
import { todayGroups, type TodayGroups } from "../lib/rules/today-groups";
import { lastActivityOf } from "./activity";
import { holidaysAround } from "./follow-ups";
import { opportunitiesOn, opportunityRows, type OpportunityRow } from "./opportunities";
import type { SalesPipeline } from "./pipeline";

/** `why`: what is behind its step, from the last thing said and the customer's own timing. */
export type TodayRow = OpportunityRow & { why: string | null };
export type TodayPage = {
  groups: TodayGroups<TodayRow>;
  /** Won since the 1st, of each kind. */
  wonThisMonth: Record<KindKey, number>;
  choices: FollowUpChoices;
};

function why(row: OpportunityRow, last: string | undefined): string | null {
  const said = last ?? (row.note ? `Note: ${row.note}` : null);
  const timing = [row.timingNote, row.timingMonth ? monthName(row.timingMonth) : null].filter(Boolean).join(", ");
  const theirs = timing ? `Their timing: ${timing}` : null;
  // One waiting on the month they chose says that first.
  return (row.step.confirm ? [theirs, said] : [said, theirs]).filter(Boolean).join(" · ") || null;
}

/** Today: what is due, in the groups a person works through, for `whose` opportunities. */
export async function loadToday(pipeline: SalesPipeline, whose: Whose, today: string): Promise<TodayPage> {
  const { profile } = pipeline;
  const [all, holidays] = await Promise.all([opportunitiesOn(pipeline), holidaysAround(today)]);
  const theirs = all.filter((o) => covers(whose, o.ownerId));
  const groups = todayGroups(await opportunityRows(theirs, today, holidays), profile, today);
  const last = await lastActivityOf(Object.values(groups).flatMap((rows) => rows.map((r) => r.id)));
  const withWhy = (rows: OpportunityRow[]): TodayRow[] => rows.map((r) => ({ ...r, why: why(r, last.get(r.id)) }));

  const month = today.slice(0, 7);
  const wonThisMonth: Record<KindKey, number> = Object.fromEntries(profile.kinds.map((k) => [k.key, 0]));
  for (const o of theirs) if (isWonStage(profile, o.stage.key) && o.closedAt && businessDate(o.closedAt).startsWith(month)) wonThisMonth[o.kind] += 1;
  return {
    groups: { must: withWhy(groups.must), important: withWhy(groups.important), attention: withWhy(groups.attention), nurture: withWhy(groups.nurture) },
    wonThisMonth,
    choices: followUpChoices(profile, today, holidays),
  };
}
