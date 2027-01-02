import { addDays } from "@/kernel/config/dates";

// The dashboard's period: the last 30 days, this quarter or this year, ending
// today. Quarters and years are the calendar's (January to March, and so on),
// not a financial year's.

export const DASH_PERIODS = ["30d", "quarter", "year"] as const;
export type DashPeriod = (typeof DASH_PERIODS)[number];

/** A run of dates, both ends included, with the words the page says it in. */
export type PeriodWindow = { from: string; to: string; label: string };

/** The period's window ending today (a YYYY-MM-DD date). */
export function periodWindow(period: DashPeriod, today: string): PeriodWindow {
  const year = today.slice(0, 4);
  if (period === "30d") return { from: addDays(today, -29), to: today, label: "last 30 days" };
  if (period === "year") return { from: `${year}-01-01`, to: today, label: "this year" };
  const firstMonth = Math.floor((Number(today.slice(5, 7)) - 1) / 3) * 3 + 1;
  return { from: `${year}-${String(firstMonth).padStart(2, "0")}-01`, to: today, label: "this quarter" };
}

/** Whether a date falls in the window; a missing date never does. */
export function inWindow(date: string | null | undefined, w: PeriodWindow): boolean {
  return Boolean(date) && (date as string) >= w.from && (date as string) <= w.to;
}
