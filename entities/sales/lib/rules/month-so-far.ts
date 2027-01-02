import { daysInMonth } from "./pace";

// The month-so-far line: how many were won by the close of each day of this
// month, from the 1st to today, to plot as a step line against the pace line (0
// on the month's eve to the target on its last day).

type MonthDay = {
  /** The day of the month, 1 to today's. */
  day: number;
  /** Won by that day's close. */
  count: number;
  /** Where an even month would be by that day's close: target × day ÷ days in the month (0 with no target). */
  pace: number;
};

/** One point per day of today's month up to today; wins in other months, or after today, are left out. */
export function monthSoFar(wonOn: readonly string[], target: number | null, today: string): MonthDay[] {
  const month = today.slice(0, 7);
  const days = daysInMonth(today);
  const upTo = Number(today.slice(8, 10));
  const perDay = new Array<number>(upTo + 1).fill(0);
  for (const on of wonOn) {
    if (on.slice(0, 7) !== month || on > today) continue;
    perDay[Number(on.slice(8, 10))] += 1;
  }
  const points: MonthDay[] = [];
  let count = 0;
  for (let day = 1; day <= upTo; day++) {
    count += perDay[day];
    points.push({ day, count, pace: target ? (target * day) / days : 0 });
  }
  return points;
}
