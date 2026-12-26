import { diffDays } from "@/kernel/config/dates";
import { isWonStage, lostStage, stageOf, type SalesProfile, type StageKey } from "../profile";
import type { NextStep } from "./next-step";

// Today, each opportunity's next step in one group whose rule can be said back.
// - A won one's step, or one on a date the contract sets: Must do when due today
//   or past, Attention in the next 7 days.
// - A confirm, once its day has come: Must do, above the rest.
// - Any other step: Must do when more than 2 days late, or as soon as it is due
//   at a stage the profile marks mustWhenDue; Important when due today or up to
//   2 days late; Attention in the next 7 days.
// - A lost one's contact in the next 7 days, late ones included: Nurture, apart
//   from the rest and never a Must do.
// Further out, or with nothing due, it is not on Today.

export type TodayLevel = "must" | "important" | "attention" | "nurture";
export type TodayGroups<T> = Record<TodayLevel, T[]>;

type Stepped = { stage: StageKey; step: NextStep };

/** How far ahead Today looks, and how late a step may be before it is a must do. */
const WEEK_DAYS = 7;
const GRACE_DAYS = 2;

const isConfirmDue = (r: Stepped, days: number) => r.step.confirm === true && days <= 0;

/** The group a next step puts its opportunity in today, or null when it is not on Today. */
function todayLevel(r: Stepped, due: string, profile: SalesProfile, today: string): TodayLevel | null {
  const days = diffDays(today, due);
  if (days > WEEK_DAYS) return null;
  if (r.stage === lostStage(profile)) return "nurture";
  if (isWonStage(profile, r.stage) || r.step.hard) return days <= 0 ? "must" : "attention";
  if (isConfirmDue(r, days)) return "must";
  if (days < -GRACE_DAYS || (stageOf(profile, r.stage).mustWhenDue && days <= 0)) return "must";
  return days <= 0 ? "important" : "attention";
}

/** New, then contract dates, then the rest. */
const rank = (s: NextStep) => (s.isNew ? 0 : s.hard ? 1 : 2);

/** The rows on Today in their groups: each earliest first, a due confirm above the rest of Must do. */
export function todayGroups<T extends Stepped>(rows: readonly T[], profile: SalesProfile, today: string): TodayGroups<T> {
  const placed = rows.flatMap((r) => {
    const { due } = r.step;
    const level = due === null ? null : todayLevel(r, due, profile, today);
    if (due === null || level === null) return [];
    return [{ r, level, due, first: level === "must" && isConfirmDue(r, diffDays(today, due)) ? 0 : 1 }];
  });
  placed.sort((a, b) => a.first - b.first || (a.due < b.due ? -1 : a.due > b.due ? 1 : 0) || rank(a.r.step) - rank(b.r.step));
  const groups: TodayGroups<T> = { must: [], important: [], attention: [], nurture: [] };
  for (const p of placed) groups[p.level].push(p.r);
  return groups;
}

/** How many Today puts in Must do, so a count elsewhere and the page never disagree. */
export function mustDoCount(rows: readonly Stepped[], profile: SalesProfile, today: string): number {
  return todayGroups(rows, profile, today).must.length;
}
