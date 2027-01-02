// The employee Time Off page's facts (TH.6), computed on the server from the
// balance, the policy and the rows so the browser receives plain values. Pure:
// no reads here, so each rule is tested without a database.
import { formatDate } from "@/kernel/ui/format";
import { hoursToDays, type LeaveBalance } from "./balance";
import { countWorkingDays, formatDays, midSentence, type LeaveType } from "./leave";
import { formatNumber, leaveTypeName, offeredLeaveTypes, type LeavePolicySummary } from "./policy";

/**
 * Whether a policy keeps leave apart by type, which is what the calendar-first
 * page (its type picker, its ring per type) is drawn for (TH.26). It does when
 * the policy accrues and either its bank holds one type, so every other type is
 * counted on its own, or it lists its own types (O1.166), each saying whether it
 * uses the balance. A pooled PTO bank under the standard types (vacation, sick
 * and personal drawn from one balance) does not, and nor does a policy that
 * accrues nothing; both get
 * the plain page. Read from the policy's rules rather than its name, so a new
 * policy lands on the right page without a code change.
 */
export function tracksLeaveByType(policy: LeavePolicySummary | null): boolean {
  if (!policy) return false;
  return policy.accrual.cadence !== "none" && (policy.accrual.bankLeaveTypes.length === 1 || policy.leaveTypes.length > 0);
}

export type BalanceFacts = {
  /**
   * Days still free to book: the balance today less approved leave already
   * booked for later this policy year. Negative when leave was taken or booked
   * ahead of accrual.
   */
  available: number;
  hoursAvailable: number;
  /** Everything this policy year has given so far: carried in, accrued and corrected. */
  earned: number;
  /** `earned` in words, split round the number so the page can set it in bold. */
  earnedLine: EarnedLine;
  taken: number;
  pending: number;
  /** Approved days booked for later this policy year, already out of `available`. */
  booked: number;
  next: { days: number; date: string } | null;
  /** The last day this year's days can be used, when some would be forfeited. */
  useBy: { date: string; atRiskDays: number; carries: string; comingDays?: number } | null;
  ratePerYear: number | null;
};

/** The balance ring's line: how much is left, or how far ahead the person is. */
function earnedLeft(f: BalanceFacts): string {
  if (f.available < 0) return `${formatDays(-f.available)} ahead of what you have earned`;
  if (f.earned <= 0) return "Nothing earned yet";
  return `${formatNumber(f.available)} of ${formatNumber(f.earned)} earned left`;
}

export type EarnedLine = { before: string; value: number | null; after: string };

/** The calendar day before `iso` (YYYY-MM-DD), read as a date, not a time. */
export function dayBefore(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

/**
 * Where this year's days came from, naming only the parts that are not zero, so
 * a correction is never left out of the sum and an empty part is never printed.
 */
export function earnedLine(carriedIn: number, accrued: number, corrected: number): EarnedLine {
  const parts = [
    { n: carriedIn, up: "carried in", down: "taken ahead last year" },
    { n: accrued, up: "accrued", down: "accrued" },
    { n: corrected, up: "added", down: "taken off" },
  ].filter((p) => p.n !== 0);
  const plus = parts.filter((p) => p.n > 0).map((p) => `${formatNumber(p.n)} ${p.up}`).join(" + ");
  const minus = parts.filter((p) => p.n < 0).map((p) => `${formatNumber(-p.n)} ${p.down}`).join(" − ");
  const sum = [plus, minus].filter(Boolean).join(" − ");
  const total = Math.round((carriedIn + accrued + corrected) * 100) / 100;
  if (accrued === 0 && total <= 0) return { before: `Nothing earned yet this year${sum ? ` · ${sum}` : ""}`, value: null, after: "" };
  if (accrued === 0) return { before: "", value: total, after: ` to start the year · ${sum}` };
  // Accrual alone is the whole of the total, so a breakdown would repeat it.
  return { before: "Earned ", value: total, after: ` this year${parts.length > 1 ? ` · ${sum}` : ""}` };
}

export function balanceFacts(b: LeaveBalance, hoursPerDay: number, carryCapHours: number | null): BalanceFacts {
  const days = (h: number) => hoursToDays(h, hoursPerDay);
  const free = Math.round((b.remainingHours - b.bookedHours) * 100) / 100;
  // Booked days fall before the year closes, so they spend hours the cap
  // check would otherwise forfeit: only what is left after them is at risk.
  const atRisk = b.nextCapCheck ? Math.max(0, b.nextCapCheck.atRiskHours - b.bookedHours) : 0;
  const nextYear = b.nextCapCheck?.date.slice(0, 4);
  return {
    available: days(free),
    hoursAvailable: free,
    earned: days(b.openingHours + b.accruedPolicyYearHours + b.adjustedPolicyYearHours),
    earnedLine: earnedLine(days(b.openingHours), days(b.accruedPolicyYearHours), days(b.adjustedPolicyYearHours)),
    taken: days(b.usedPolicyYearHours),
    pending: days(b.pendingHours),
    booked: days(b.bookedHours),
    next: b.nextAccrual ? { days: days(b.nextAccrual.hours), date: b.nextAccrual.date } : null,
    useBy:
      b.nextCapCheck && atRisk > 0
        ? {
            date: dayBefore(b.nextCapCheck.date),
            atRiskDays: days(atRisk),
            // Said beside the figure, which can be more than the person holds today.
            ...(b.nextCapCheck.comingHours ? { comingDays: days(b.nextCapCheck.comingHours) } : {}),
            // Days are only at risk above the cap, so the whole cap carries.
            carries: carryCapHours
              ? `${formatDays(days(carryCapHours))} ${days(carryCapHours) === 1 ? "carries" : "carry"} into ${nextYear}`
              : `nothing carries into ${nextYear}`,
          }
        : null,
    ratePerYear: b.tier ? days(b.tier.hoursPerYear) : null,
  };
}

const isWeekend = (iso: string) => {
  const w = new Date(`${iso}T00:00:00Z`).getUTCDay();
  return w === 0 || w === 6;
};

/** Every day from `from` to `to`, both included. */
function eachDay(from: string, to: string): string[] {
  const out: string[] = [];
  const d = new Date(`${from}T00:00:00Z`);
  const end = new Date(`${to}T00:00:00Z`);
  for (; d <= end; d.setUTCDate(d.getUTCDate() + 1)) out.push(d.toISOString().slice(0, 10));
  return out;
}

/**
 * Who is out on each working day of the window: names only, one entry per
 * person, never on a weekend or a closed holiday, and never the viewer, whose
 * own leave the calendar draws by type instead.
 */
export function outByDay(
  spans: { personId: string; name: string; start: string; end: string }[],
  from: string,
  to: string,
  closed: ReadonlySet<string>,
  viewerPersonId: string | null,
): Record<string, string[]> {
  const map: Record<string, string[]> = {};
  for (const s of spans) {
    if (s.personId === viewerPersonId) continue;
    const a = s.start > from ? s.start : from;
    const b = s.end < to ? s.end : to;
    if (a > b) continue;
    for (const iso of eachDay(a, b)) {
      if (isWeekend(iso) || closed.has(iso)) continue;
      const names = (map[iso] ??= []);
      if (!names.includes(s.name)) names.push(s.name);
    }
  }
  return map;
}

export type OwnLeaveRow = {
  id: string;
  leaveType: string;
  status: string;
  startDate: string;
  endDate: string;
  isHalfDay: boolean;
  reason: string | null;
  days: number | null;
  /** The business date it was booked on, which decides how long it can be undone. */
  bookedOn: string;
};

const LIVE = new Set(["requested", "approved", "taken"]);

/** The viewer's own leave on each working day: its type and whether it is still waiting. */
export function ownByDay(rows: OwnLeaveRow[], closed: ReadonlySet<string>): Record<string, { type: string; pending: boolean }> {
  const map: Record<string, { type: string; pending: boolean }> = {};
  for (const r of rows) {
    if (!LIVE.has(r.status)) continue;
    for (const iso of eachDay(r.startDate, r.endDate)) {
      if (isWeekend(iso) || closed.has(iso)) continue;
      map[iso] = { type: r.leaveType, pending: r.status === "requested" };
    }
  }
  return map;
}

/** Working days taken or booked per leave type since `since` (the policy year's start). */
export function daysByType(rows: OwnLeaveRow[], since: string | null, holidays: string[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const r of rows) {
    if (r.status !== "approved" && r.status !== "taken") continue;
    if (since && r.endDate < since) continue;
    const n = r.days ?? countWorkingDays(r.startDate, r.endDate, r.isHalfDay, holidays);
    out[r.leaveType] = (out[r.leaveType] ?? 0) + n;
  }
  return out;
}

export type LeaveRing = { type: string; label: string; value: string; fraction: number | null; sub: string };

const MAX_RINGS = 4;
// The types the rings show when nothing else was taken this year; one a policy does not offer is skipped.
const RING_DEFAULTS: LeaveType[] = ["sick", "sick_social_insurance", "personal", "bereavement"];

/**
 * The rings under the balance. The first is the balance itself, under the name
 * of the bank's first type; types that share it come next, because they shrink
 * it; then the types taken this policy year and the usual ones, up to four. A
 * type the policy no longer offers gets no ring; its past leave stays in the
 * person's requests.
 */
export function leaveRings(policy: LeavePolicySummary, facts: BalanceFacts, taken: Record<string, number>): LeaveRing[] {
  const own = policy.leaveTypes;
  const name = (t: string) => leaveTypeName(t, own);
  const [main, ...sharing] = policy.accrual.bankLeaveTypes;
  if (!main) return [];
  const mainName = midSentence(name(main));
  const rings: LeaveRing[] = [
    {
      type: main,
      label: name(main),
      value: formatNumber(facts.available),
      fraction: facts.earned > 0 ? Math.max(0, Math.min(1, facts.available / facts.earned)) : 0,
      sub: [
        earnedLeft(facts),
        ...(sharing.length > 0
          ? [`${sharing.map((t) => midSentence(name(t))).join(" and ")} ${sharing.length === 1 ? "uses" : "use"} it too`]
          : [
              facts.next ? `+${formatNumber(facts.next.days)} on ${formatDate(facts.next.date)}` : null,
              facts.ratePerYear ? `${formatNumber(facts.ratePerYear)} a year` : null,
            ]),
      ].filter(Boolean).join(" · "),
    },
  ];
  const offered = new Set<string>(offeredLeaveTypes(own).map((o) => o.type));
  const rest = [...sharing, ...Object.keys(taken).filter((t) => offered.has(t)), ...RING_DEFAULTS.filter((t) => offered.has(t))]
    .filter((t, i, all) => t !== main && all.indexOf(t) === i)
    .slice(0, MAX_RINGS - 1);
  for (const t of rest) {
    const n = taken[t] ?? 0;
    rings.push({
      type: t,
      label: name(t),
      value: n > 0 ? formatNumber(n) : "0",
      fraction: null,
      sub: `${n > 0 ? `${formatDays(n)} taken this year` : "None taken this year"} · ${sharing.includes(t) ? "uses" : "never uses"} your ${mainName}`,
    });
  }
  return rings;
}

/** Waiting requests, and everything already decided or withdrawn, newest first as given. */
export function splitRequests<T extends { status: string }>(rows: T[]): { pending: T[]; history: T[] } {
  return { pending: rows.filter((r) => r.status === "requested"), history: rows.filter((r) => r.status !== "requested") };
}
