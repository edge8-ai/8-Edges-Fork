import { addDays, addWorkdays, dateMs, nextWorkday } from "@/kernel/config/dates";
import type { SalesProfile, StageKey } from "../profile";

// When the next follow-up falls. A follow-up rolls forward instead of being
// recreated, so every way of setting one lands here: the default for a new
// opportunity and for reaching a stage, and each choice "Set the next
// follow-up" offers. Every date is a working day: Monday to Friday, less the
// public holidays passed in.

/** A choice in "Set the next follow-up", besides a month. */
export const FOLLOW_UP_PICKS = ["tomorrow", "monday", "next_week", "two_weeks"] as const;
export type FollowUpPick = (typeof FOLLOW_UP_PICKS)[number];

/**
 * What sets the next follow-up: a new opportunity or a stage reached (the profile's days), a pick, a
 * month (its first day, "2027-02-01"), or a day the step names, such as a visit booked on a call.
 */
export type FollowUpWhen = { after: "new" } | { reaching: StageKey } | { pick: FollowUpPick } | { month: string } | { on: string };

/** `iso` itself when it is a working day, else the first working day after it. */
export function workdayOnOrAfter(iso: string, holidays: ReadonlySet<string>): string {
  let d = nextWorkday(iso);
  while (holidays.has(d)) d = nextWorkday(addDays(d, 1));
  return d;
}

/** The next Monday after today (a week on, when today is a Monday). */
function nextMonday(today: string): string {
  const day = new Date(dateMs(today)).getUTCDay(); // 0 Sunday … 6 Saturday
  return addDays(today, (8 - day) % 7 || 7);
}

/**
 * The next follow-up's date, never today or earlier; a day the step names may be today. Null for a
 * stage the profile sets no follow-up at, so the caller keeps the date there is.
 */
export function nextFollowUp(when: { reaching: StageKey }, profile: SalesProfile, today: string, holidays: ReadonlySet<string>): string | null;
export function nextFollowUp(when: Exclude<FollowUpWhen, { reaching: StageKey }>, profile: SalesProfile, today: string, holidays: ReadonlySet<string>): string;
export function nextFollowUp(when: FollowUpWhen, profile: SalesProfile, today: string, holidays: ReadonlySet<string>): string | null {
  const soonest = addWorkdays(today, 1, holidays);
  const inWorkdays = (days: number) => (days < 1 ? soonest : addWorkdays(today, days, holidays));
  if ("on" in when) {
    const day = workdayOnOrAfter(when.on, holidays);
    return day > today ? day : today;
  }
  if ("after" in when) return inWorkdays(profile.followUpWorkdays.new);
  if ("reaching" in when) {
    const days = profile.followUpWorkdays.reaching[when.reaching];
    return days === undefined ? null : inWorkdays(days);
  }
  if ("month" in when) {
    const first = workdayOnOrAfter(when.month, holidays);
    return first > today ? first : soonest;
  }
  switch (when.pick) {
    case "tomorrow":
      return soonest;
    case "monday":
      return workdayOnOrAfter(nextMonday(today), holidays);
    case "next_week":
      return workdayOnOrAfter(addDays(today, 7), holidays);
    case "two_weeks":
      return workdayOnOrAfter(addDays(today, 14), holidays);
  }
}
