import { addDays, isWeekend } from "@/kernel/config/dates";

// Where someone stands against a monthly target. The pace mark is where they
// would be today if the month's target came evenly: target × the day of the
// month ÷ the days in it, today counted as gone (day 20 of 30 is two thirds).
// "A week" is Monday to Friday, so the weekly rate spreads what is left over
// the working weeks left.

type PaceStatus = "no_target" | "reached" | "on_pace" | "behind";

export type Pace = {
  status: PaceStatus;
  /** Where an even month would be by today, unrounded: the bar's tick. */
  paceNow: number;
  /** Whole ones an even month would have by today ("on pace would be 4 by today"). */
  expectedNow: number;
  /** How many short of expectedNow; 0 unless behind. */
  behindBy: number;
  /** How many are left to reach the target; 0 once reached or with no target. */
  toGo: number;
  /** About how many a week from today to the month's end, one decimal; 0 when nothing is to go. */
  perWeek: number;
  /** Days of the month after today ("10 days to go"). */
  daysToGo: number;
};

/** How many days the month of a YYYY-MM-DD date has (28 to 31). */
export function daysInMonth(today: string): number {
  const [y, m] = today.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** Monday-to-Friday days from today to the month's last day, both counted. */
function workdaysLeft(today: string, days: number): number {
  const last = `${today.slice(0, 8)}${String(days).padStart(2, "0")}`;
  let n = 0;
  for (let d = today; d <= last; d = addDays(d, 1)) if (!isWeekend(d)) n++;
  return n;
}

/**
 * Pace against a monthly target. A null target is "No target set"; a 0 target asks for nothing, so it
 * is reached and never behind. Behind means at least one whole short of where an even month would be.
 */
export function pace(actual: number, target: number | null, today: string): Pace {
  const days = daysInMonth(today);
  const day = Number(today.slice(8, 10));
  const daysToGo = days - day;
  if (target === null) return { status: "no_target", paceNow: 0, expectedNow: 0, behindBy: 0, toGo: 0, perWeek: 0, daysToGo };

  const paceNow = (target * day) / days;
  // A hair of slack so 6 × 20 ÷ 30 stays 4, never 3.999….
  const expectedNow = Math.floor(paceNow + 1e-9);
  const toGo = Math.max(0, target - actual);
  // With less than a working week left, the week's rate is all that is left.
  const weeks = Math.max(1, workdaysLeft(today, days) / 5);
  const perWeek = toGo === 0 ? 0 : Math.round((toGo / weeks) * 10) / 10;
  const behindBy = Math.max(0, expectedNow - actual);
  const status: PaceStatus = actual >= target ? "reached" : behindBy > 0 ? "behind" : "on_pace";
  return { status, paceNow, expectedNow, behindBy: status === "behind" ? behindBy : 0, toGo, perWeek, daysToGo };
}
