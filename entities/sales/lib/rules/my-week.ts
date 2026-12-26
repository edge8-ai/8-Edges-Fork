import { addDays, dateMs, isWeekend } from "@/kernel/config/dates";

// The viewer's own week, from the calls, emails and notes logged against
// opportunities. It is Monday to today. A follow-up done is a call, email or
// note the viewer logged that set the next follow-up date; it was late when it
// was logged after the date then in force on that opportunity, which the row
// before it set. The first follow-up on an opportunity was set when it came in,
// not by a logged row, so it is never counted late. The on-time streak is the
// working days in a row, up to today, since the viewer last did one late;
// nothing counts while one of theirs is overdue now.
//
// It is for the viewer about themselves: no page shows one person's week to
// another.

export type LoggedActivity = {
  dealId: string;
  kind: "call" | "email" | "note" | "text";
  /** The day it was logged. */
  on: string;
  /** When it was logged (an ISO timestamp), for the order within a day. */
  at: string;
  /** The next follow-up date it set, or null (a note may keep the date). */
  followUpOn: string | null;
  /** Logged by the viewer. */
  mine: boolean;
};

export type MyWeek = {
  calls: number;
  followUps: number;
  late: number;
  /** Working days in a row, up to today, with none of the viewer's follow-ups done late. */
  streak: number;
  /** No late one in what was read (from `since`), so the streak may be longer: "10 or more". */
  streakAtLeast: boolean;
};

/** Monday of the week a date falls in. */
function mondayOf(today: string): string {
  return addDays(today, -((new Date(dateMs(today)).getUTCDay() + 6) % 7));
}

function workdaysFrom(from: string, to: string): number {
  let n = 0;
  for (let d = from; d <= to; d = addDays(d, 1)) if (!isWeekend(d)) n++;
  return n;
}

/**
 * The viewer's week. `activity` holds every row read on the opportunities the
 * viewer logged against since `since` (anyone's, so the date in force is
 * known); `overdueNow` is how many of the viewer's follow-ups are overdue today.
 */
export function myWeek(activity: readonly LoggedActivity[], overdueNow: number, today: string, since: string): MyWeek {
  const monday = mondayOf(today);
  const sorted = [...activity].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  const due = new Map<string, string>();
  let calls = 0;
  let followUps = 0;
  let late = 0;
  let lastLate: string | null = null;
  for (const a of sorted) {
    const thisWeek = a.on >= monday && a.on <= today;
    if (a.mine && a.kind === "call" && thisWeek) calls++;
    if (a.followUpOn === null) continue;
    if (a.mine) {
      const inForce = due.get(a.dealId);
      const wasLate = inForce !== undefined && a.on > inForce;
      if (thisWeek) {
        followUps++;
        if (wasLate) late++;
      }
      if (wasLate && a.on >= since && (lastLate === null || a.on > lastLate)) lastLate = a.on;
    }
    due.set(a.dealId, a.followUpOn);
  }
  if (overdueNow > 0) return { calls, followUps, late, streak: 0, streakAtLeast: false };
  const from = lastLate === null ? since : addDays(lastLate, 1);
  return { calls, followUps, late, streak: workdaysFrom(from, today), streakAtLeast: lastLate === null };
}
