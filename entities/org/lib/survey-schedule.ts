import { z } from "zod";
import { addDays } from "@/kernel/config/dates";

// A survey's schedule (T1.104.5): the months a round is due, on the 1st. A
// week before each date, whoever started the survey's last round is told in
// their Inbox that the next one is due; nothing opens by itself, as with a
// client review framework's opening nudge (CR.3.5), whose rules this copies
// without sharing its event, its Inbox kind or its keys.
//
// Employee and client surveys run on a schedule (Team Pulse and Client
// Satisfaction both run in June and December, I3.51); a workshop survey runs
// once per event and keeps no schedule. Only an Edge8 team member is ever
// told, whoever answers the survey: the reminder goes to whoever started the
// last round, never to a respondent, and a survey whose last round was started
// by someone who has left tells nobody.
//
// Pure, so the survey builder can show the next date in the browser; the
// daily read and publish are in survey-round-nudge.ts.

/** How many days before the due date the reminder goes. */
const SCHEDULE_NUDGE_DAYS_BEFORE = 7;

/** A round started this close before the due date counts as that date's round. */
const ALREADY_STARTED_WITHIN_DAYS = 60;

/** The categories whose surveys may run on a schedule. */
export const SCHEDULED_CATEGORIES = ["employee", "client"] as const;

/** Whether a survey of this category may carry a schedule. */
export function isScheduledCategory(category: string | null | undefined): boolean {
  return (SCHEDULED_CATEGORIES as readonly string[]).includes(category ?? "");
}

const monthsSchema = z.array(z.number().int().min(1).max(12));

/** The months a survey's rounds are due, 1–12, sorted and unique; [] when it has no schedule. */
export function scheduleMonths(metadata: unknown): number[] {
  const raw = metadata && typeof metadata === "object" ? (metadata as Record<string, unknown>).schedule : undefined;
  const months = raw && typeof raw === "object" ? (raw as Record<string, unknown>).months : undefined;
  const parsed = monthsSchema.safeParse(months);
  return parsed.success ? [...new Set(parsed.data)].sort((a, b) => a - b) : [];
}

/** The survey's metadata with its schedule set, or removed when no month is picked; other keys are kept. */
export function metadataWithSchedule(metadata: unknown, months: readonly number[]): Record<string, unknown> {
  const base = metadata && typeof metadata === "object" && !Array.isArray(metadata) ? { ...(metadata as Record<string, unknown>) } : {};
  const clean = [...new Set(months)].filter((m) => Number.isInteger(m) && m >= 1 && m <= 12).sort((a, b) => a - b);
  if (clean.length === 0) delete base.schedule;
  else base.schedule = { months: clean };
  return base;
}

const dueOn = (year: number, month: number) => `${year}-${String(month).padStart(2, "0")}-01`;

/** The first due date strictly after today, as an ISO date; null with no months. */
export function nextDueDate(months: readonly number[], todayISO: string): string | null {
  const year = Number(todayISO.slice(0, 4));
  const dates = [year, year + 1].flatMap((y) => months.map((m) => dueOn(y, m))).sort();
  return dates.find((d) => d > todayISO) ?? null;
}

export type ScheduledSurvey = { id: string; name: string; months: readonly number[]; lastRound: { startedOn: string; startedBy: string | null } | null };

export type RoundDue = { surveyId: string; surveyName: string; ownerPersonId: string; dueOn: string };

/**
 * The surveys whose reminder is due today, and who hears it. Pure.
 *
 * - The window is the week before a due date, up to the day before it.
 * - A round started within sixty days before the date is that date's round,
 *   and nothing is sent.
 * - The person told is whoever started the survey's last round; with no
 *   starter on record, whoever started the latest round on any scheduled
 *   survey; with neither, nobody. Only someone in `team` is ever told.
 */
export function roundRemindersDue(
  surveys: readonly ScheduledSurvey[],
  latestStarter: string | null,
  team: ReadonlySet<string>,
  todayISO: string,
): RoundDue[] {
  const year = Number(todayISO.slice(0, 4));
  const due: RoundDue[] = [];
  for (const s of surveys) {
    const date = [year, year + 1]
      .flatMap((y) => s.months.map((m) => dueOn(y, m)))
      .find((d) => todayISO >= addDays(d, -SCHEDULE_NUDGE_DAYS_BEFORE) && todayISO < d);
    if (!date) continue;
    if (s.lastRound && s.lastRound.startedOn >= addDays(date, -ALREADY_STARTED_WITHIN_DAYS)) continue;
    const owner = s.lastRound?.startedBy ?? latestStarter;
    if (!owner || !team.has(owner)) continue;
    due.push({ surveyId: s.id, surveyName: s.name, ownerPersonId: owner, dueOn: date });
  }
  return due;
}
