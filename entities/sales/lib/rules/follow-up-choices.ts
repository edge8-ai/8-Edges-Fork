import { shortDay } from "@/kernel/config/dates";
import type { SalesProfile } from "../profile";
import { FOLLOW_UP_PICKS, nextFollowUp, type FollowUpPick } from "./next-follow-up";
import { addMonths } from "./nurture-cadence";

// What "Set the next follow-up" offers: four near days and the next twelve
// months, each with the working day it lands on, so the day is seen before it
// is picked.

const PICK_LABEL: Record<FollowUpPick, string> = { tomorrow: "Tomorrow", monday: "Monday", next_week: "Next week", two_weeks: "In 2 weeks" };
const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** "February 2027", of the month's first day. */
export const monthName = (firstDay: string): string => `${MONTH_NAMES[Number(firstDay.slice(5, 7)) - 1]} ${firstDay.slice(0, 4)}`;

export type FollowUpChoices = {
  picks: { key: FollowUpPick; label: string; on: string }[];
  /** `value` is the month's first day. */
  months: { value: string; label: string; on: string }[];
};

export function followUpChoices(profile: SalesProfile, today: string, holidays: ReadonlySet<string>): FollowUpChoices {
  const thisMonth = `${today.slice(0, 7)}-01`;
  return {
    picks: FOLLOW_UP_PICKS.map((key) => ({ key, label: PICK_LABEL[key], on: shortDay(nextFollowUp({ pick: key }, profile, today, holidays)) })),
    months: Array.from({ length: 12 }, (_, i) => addMonths(thisMonth, i)).map((value) => ({ value, label: monthName(value), on: shortDay(nextFollowUp({ month: value }, profile, today, holidays)) })),
  };
}
