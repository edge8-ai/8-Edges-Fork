import { z } from "zod";
import type { MustState } from "./must";

// The must-do rules' settings: what each rule needs to run, and every stored setting in words. The
// views read these as text and numbers, and a rule missing one of its days would quietly never fire,
// so each rule has a schema and a rule that does not fit it says so. Pure; data/rules.ts reads.

export type RuleKey = "arrears" | "final_report" | "inspection_report" | "dispute" | "bond_open";
/** The legal rules first; a bond still open, which is counted and never a must do, last. */
const RULE_KEYS = ["arrears", "final_report", "inspection_report", "dispute", "bond_open"] as const satisfies readonly RuleKey[];
export const ruleOrder = (a: RuleKey, b: RuleKey) => RULE_KEYS.indexOf(a) - RULE_KEYS.indexOf(b);

const days = z.number().int().min(0).max(9999);
/** The name of a task or a step, matched as the database's `ilike` does: % stands for anything. */
const named = z.string().trim().min(1);
const words = z.record(z.unknown()).optional();

const SETTINGS: Record<RuleKey, z.ZodType> = {
  arrears: z.object({
    policy_day: days,
    soon_day: days,
    second_after_days: days,
    third_after_days: days,
    third_legal_days: days.optional(),
    task_summary: named,
    first_step: named,
    second_step: named,
    third_step: named,
    legal_sections: z.array(z.string().nullable()).max(3).optional(),
    pause_task_contains: z.array(named).optional(),
    currency: z.string().regex(/^[A-Z]{3}$/).optional(),
    words,
  }),
  final_report: z.object({
    policy_day: days,
    soon_day: days,
    backstop_day: days.optional(),
    legal_days: days.optional(),
    legal_section: z.string().optional(),
    task_summary: named,
    clear_step: named,
    tick_from_days_before_end: days,
    window_days: days,
    inspection_kind: named.optional(),
    inspection_from_days_before: days.optional(),
    inspection_to_days_after: days.optional(),
    words,
  }),
  inspection_report: z.object({
    policy_day: days,
    soon_day: days,
    window_days: days,
    inspection_kind: named,
    states: z.array(z.enum(["booked", "held", "closed"])).optional(),
    legal_days: days.optional(),
    legal_section: z.string().optional(),
    words,
  }),
  dispute: z.object({ task_summary: named, legal_section: z.string().optional(), words }),
  bond_open: z.object({ open_days: days, task_summary: named, dispute_step: named.optional(), court_task_summary: named.optional() }),
};

/** What is wrong with a rule's settings, or null when it can run. */
export function settingsProblem(rule: RuleKey, settings: Record<string, unknown>): string | null {
  const parsed = SETTINGS[rule].safeParse(settings);
  return parsed.success ? null : parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message.toLowerCase()}`).join("; ");
}

/** Where a setting comes from: a law, the agency's own rule, a name in the property system, or a default nobody has changed. */
export type SettingKind = "law" | "policy" | "checklist" | "default";

/** Every setting, named, with its kind; one not named here reads as a default under its own key. */
const SETTING: Record<string, { label: string; kind: SettingKind }> = {
  policy_day: { label: "Must do from day", kind: "policy" },
  backstop_day: { label: "Shown to whoever covers from day", kind: "policy" },
  soon_day: { label: "Coming up from day", kind: "default" },
  second_after_days: { label: "Second notice, days after the first is ticked", kind: "policy" },
  third_after_days: { label: "Court step, days after the second is ticked", kind: "policy" },
  third_legal_days: { label: "Court step's legal deadline, days after the second is ticked", kind: "law" },
  legal_days: { label: "Legal deadline, days", kind: "law" },
  legal_section: { label: "Legal section", kind: "law" },
  legal_sections: { label: "Legal sections, by step", kind: "law" },
  task_summary: { label: "Task it reads", kind: "checklist" },
  first_step: { label: "First notice's step", kind: "checklist" },
  second_step: { label: "Second notice's step", kind: "checklist" },
  third_step: { label: "Court step", kind: "checklist" },
  clear_step: { label: "Step that clears it", kind: "checklist" },
  dispute_step: { label: "Dispute's step", kind: "checklist" },
  court_task_summary: { label: "Court task it reads", kind: "checklist" },
  pause_task_contains: { label: "Paused by an open task naming", kind: "policy" },
  tick_from_days_before_end: { label: "A tick counts from days before the end", kind: "default" },
  window_days: { label: "Looks back, days", kind: "default" },
  inspection_kind: { label: "Inspection it reads", kind: "checklist" },
  inspection_from_days_before: { label: "Inspection counts from days before the end", kind: "default" },
  inspection_to_days_after: { label: "Inspection counts to days after the end", kind: "default" },
  states: { label: "Inspection states", kind: "default" },
  open_days: { label: "Still open after, days", kind: "policy" },
  currency: { label: "Currency", kind: "policy" },
  words: { label: "Steps in the agency's own words", kind: "policy" },
};

export type SettingLine = { key: string; label: string; kind: SettingKind; value: string };

function valueText(v: unknown): string {
  if (Array.isArray(v)) return v.map((x) => (x === null ? "none" : valueText(x))).join(", ");
  if (typeof v === "string") return v.replace(/%/g, "…");
  if (v && typeof v === "object") return Object.keys(v).map((k) => k.replaceAll("_", " ")).join(", ");
  return String(v);
}

/** A rule's stored settings, every one, in words. */
export function settingLines(settings: Record<string, unknown>): SettingLine[] {
  return Object.entries(settings).map(([key, value]) => ({ key, label: SETTING[key]?.label ?? key, kind: SETTING[key]?.kind ?? "default", value: valueText(value) }));
}

export type StateCounts = Record<MustState, number>;

/** Counts by state, each rule's or team's own rows added up. A state this does not know is left out. */
export function stateCounts(rows: readonly { state: string; n: number }[]): StateCounts {
  const out: StateCounts = { due: 0, soon: 0, waiting: 0, paused: 0 };
  for (const r of rows) if (r.state in out) out[r.state as MustState] += r.n;
  return out;
}

/** "12 due · 5 coming up · 2 waiting · 1 paused", the last two only when there are any. */
export const stateCountsText = (c: StateCounts) =>
  `${c.due} due · ${c.soon} coming up${c.waiting > 0 ? ` · ${c.waiting} waiting` : ""}${c.paused > 0 ? ` · ${c.paused} paused` : ""}`;

/**
 * A rule's count today against the last one recorded before today: none after a day with some, or
 * more than double, has changed sharply. A rule that stops firing says nothing by itself, so its
 * count is watched.
 */
export function changedSharply(previous: number | null, now: number): boolean {
  if (previous === null || previous === 0) return false;
  return now === 0 || now > previous * 2;
}
