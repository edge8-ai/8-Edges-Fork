// The leave policy row as the app reads it: the structured accrual rules
// (validated, since `tiers` is JSON) plus the labels every surface uses to
// describe them. Browser-safe: no data client, so the admin editor and the
// server pages share one vocabulary.
import { z } from "zod";
import type { AccrualCadence, AccrualPolicy, AccrualTier, YearBasis } from "./balance";
import { LEAVE_TYPES, LEAVE_TYPE_LABEL, type LeaveType } from "./leave";

export const YEAR_BASES = ["calendar", "anniversary"] as const satisfies readonly YearBasis[];
export const ACCRUAL_CADENCES = ["none", "monthly", "semi_monthly"] as const satisfies readonly AccrualCadence[];

export const YEAR_BASIS_LABEL: Record<YearBasis, string> = {
  calendar: "Calendar year, resets 1 January",
  anniversary: "Anniversary year, resets on the day accrual started",
};

// The day accrual and the leave year count from. The Edge8 policy counts from
// the first contract (the day probation ended); a client policy may count from
// the start date.
export const COUNTS_FROM = ["probation_end", "start_date"] as const;
export type CountsFrom = (typeof COUNTS_FROM)[number];
export const COUNTS_FROM_LABEL: Record<CountsFrom, string> = {
  probation_end: "the day probation ended (the first contract)",
  start_date: "the start date",
};

export const CADENCE_LABEL: Record<AccrualCadence, string> = {
  none: "No paid leave",
  monthly: "Monthly, on the last day of the month",
  semi_monthly: "Twice a month, on the 15th and the last day",
};

export const tierSchema = z.object({
  fromYear: z.number().int().min(1),
  hoursPerYear: z.number().min(0),
});
export const tiersSchema = z.array(tierSchema);

// One leave type as a policy offers it: the policy's own name for it, the line
// that says when to pick it, and how many paid days it gives when that is a
// fixed number. `days` is shown beside a longer request and never refuses it.
export const leaveTypeOptionSchema = z.object({
  type: z.enum(LEAVE_TYPES),
  label: z.string().trim().min(1).max(60),
  note: z.string().trim().max(160).default(""),
  days: z.number().positive().optional(),
});
export const leaveTypeOptionsSchema = z
  .array(leaveTypeOptionSchema)
  .refine((list) => new Set(list.map((o) => o.type)).size === list.length, "Each leave type can be listed once.");
export type LeaveTypeOption = z.infer<typeof leaveTypeOptionSchema>;

// What a policy that lists none of its own offers, in this order, under the
// usual names. Shorter than LEAVE_TYPES on purpose: a type added for one
// policy must not appear on every other policy's form.
const STANDARD_LEAVE_TYPES: readonly LeaveType[] = [
  "vacation", "sick", "personal", "parental", "bereavement", "unpaid", "public_holiday", "other",
];

export type LeavePolicySummary = {
  id: string;
  name: string;
  autoApprove: boolean;
  policyText: string | null;
  accrual: AccrualPolicy;
  honourImportedBalance: boolean;
  countsFrom: CountsFrom;
  /** The types this policy lists for itself, in order; empty means the standard ones (offeredLeaveTypes). */
  leaveTypes: LeaveTypeOption[];
};

// The columns the summary needs, as one select string so every reader asks
// for the same shape.
export const POLICY_COLUMNS =
  "id, name, auto_approve, policy_text, year_basis, accrual_cadence, tiers, hours_per_day, min_increment_hours, carry_cap_hours, bank_leave_types, honour_imported_balance, counts_from, leave_types";

export type PolicyDbRow = {
  id: string;
  name: string;
  auto_approve: boolean;
  policy_text: string | null;
  year_basis: string;
  accrual_cadence: string;
  tiers: unknown;
  hours_per_day: number | string;
  min_increment_hours: number | string;
  carry_cap_hours: number | string | null;
  bank_leave_types: string[] | null;
  honour_imported_balance: boolean;
  counts_from: string;
  leave_types: unknown;
};

const num = (v: number | string | null | undefined): number | null => {
  if (v === null || v === undefined) return null;
  const n = typeof v === "string" ? Number(v) : v;
  return Number.isFinite(n) ? n : null;
};

// Tiers come back sorted so the "last tier at or below the service year" rule
// in balance.ts holds however an admin typed them in.
export function parseTiers(value: unknown): AccrualTier[] {
  const parsed = tiersSchema.safeParse(value);
  if (!parsed.success) return [];
  return [...parsed.data].sort((a, b) => a.fromYear - b.fromYear);
}

// A list that does not parse reads as none, so the standard types show rather
// than half a list. The write side refuses such a list (leaveTypeOptionsSchema).
export function parseLeaveTypes(value: unknown): LeaveTypeOption[] {
  const parsed = leaveTypeOptionsSchema.safeParse(value);
  return parsed.success ? parsed.data : [];
}

/** The types a person on this policy may ask for: the policy's own list, or the standard ones. */
export function offeredLeaveTypes(own: readonly LeaveTypeOption[] | null | undefined): LeaveTypeOption[] {
  if (own && own.length > 0) return [...own];
  return STANDARD_LEAVE_TYPES.map((type) => ({ type, label: LEAVE_TYPE_LABEL[type], note: "" }));
}

/** The types an admin may record for somebody: the standard ones, and the ones only that person's policy lists. */
export function recordableLeaveTypes(own: readonly LeaveTypeOption[] | null | undefined): LeaveType[] {
  return LEAVE_TYPES.filter((t) => STANDARD_LEAVE_TYPES.includes(t) || own?.some((o) => o.type === t));
}

/** A stored type's name: the policy's own where it lists one, else the usual name, so past leave of a dropped type keeps its name. */
export function leaveTypeName(type: string, own: readonly LeaveTypeOption[] | null | undefined): string {
  return own?.find((o) => o.type === type)?.label ?? LEAVE_TYPE_LABEL[type as LeaveType] ?? type;
}

/** What to say when a request is longer than the paid days its type gives, or null. */
export function overLimitNote(option: LeaveTypeOption | undefined, days: number): string | null {
  if (!option?.days || days <= option.days) return null;
  return `${option.label} gives ${formatNumber(option.days)} paid ${option.days === 1 ? "day" : "days"}. You are asking for ${formatNumber(days)}.`;
}

export function toPolicySummary(row: PolicyDbRow): LeavePolicySummary {
  const yearBasis = (YEAR_BASES as readonly string[]).includes(row.year_basis) ? (row.year_basis as YearBasis) : "calendar";
  const cadence = (ACCRUAL_CADENCES as readonly string[]).includes(row.accrual_cadence)
    ? (row.accrual_cadence as AccrualCadence)
    : "none";
  return {
    id: row.id,
    name: row.name,
    autoApprove: row.auto_approve,
    policyText: row.policy_text,
    honourImportedBalance: row.honour_imported_balance,
    countsFrom: (COUNTS_FROM as readonly string[]).includes(row.counts_from) ? (row.counts_from as CountsFrom) : "probation_end",
    leaveTypes: parseLeaveTypes(row.leave_types),
    accrual: {
      yearBasis,
      cadence,
      tiers: parseTiers(row.tiers),
      hoursPerDay: num(row.hours_per_day) ?? 8,
      minIncrementHours: num(row.min_increment_hours) ?? 4,
      carryCapHours: num(row.carry_cap_hours),
      bankLeaveTypes: row.bank_leave_types ?? ["vacation"],
    },
  };
}

// "Years 1 to 2: 10 days (3.33 h per period)" for each tier, in order.
export function describeTiers(accrual: AccrualPolicy): { years: string; days: string; perPeriod: string }[] {
  const periods = accrual.cadence === "semi_monthly" ? 24 : accrual.cadence === "monthly" ? 12 : 0;
  return accrual.tiers.map((t, i) => {
    const next = accrual.tiers[i + 1];
    const years = next
      ? next.fromYear - t.fromYear === 1
        ? `Year ${t.fromYear}`
        : `Years ${t.fromYear} to ${next.fromYear - 1}`
      : `Year ${t.fromYear} onward`;
    const days = formatNumber(t.hoursPerYear / accrual.hoursPerDay);
    const perPeriod = periods > 0 ? `${formatNumber(t.hoursPerYear / periods)} h per period` : "";
    return { years, days: `${days} days (${formatNumber(t.hoursPerYear)} h)`, perPeriod };
  });
}

// Up to two decimals, trailing zeros dropped: 3.3333 → "3.33", 8 → "8".
export function formatNumber(n: number): string {
  return String(Math.round(n * 100) / 100);
}

// Split the stored policy text into paragraphs for rendering; blank lines
// separate them and single line breaks stay inside a paragraph.
export function policyParagraphs(text: string | null | undefined): string[] {
  if (!text) return [];
  return text
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
}
