// Must do: the steps that cannot wait today, as property_must_do gives them. The rules live in that
// view, so nothing here decides what is due: this splits the rows by state and orders them. The
// view has no order key, so the order is here, in mustDoOrder: a step at or past its legal deadline
// first, by how far past it, then by days past the agency's own trigger. Pure, so a client
// component may import it. Its words are must-words.ts's.

export type MustRule = "arrears" | "final_report" | "inspection_report" | "dispute";
export type MustState = "due" | "soon" | "waiting" | "paused";
/** Why the list thinks a step is outstanding, in the view's words. */
export type MustEvidence =
  | "no_task"
  | "step_unticked"
  | "earlier_round_tick"
  | "first_ticked"
  | "second_ticked"
  | "still_booked"
  | "not_published"
  | "dispute_open";

/** A row of property_must_do. */
export type MustDoRow = {
  must_id: string;
  rule_key: MustRule;
  rule_version: number;
  rule_status: "shadow" | "live";
  stage: number;
  state: MustState;
  record_kind: "tenancy" | "inspection" | "task";
  record_id: string;
  unit_id: string | null;
  task_id: string | null;
  owner_member_id: string | null;
  for_backstop: boolean | null;
  evidence: MustEvidence;
  anchor_on: string;
  trigger_on: string;
  legal_due_on: string | null;
  legal_section: string | null;
  days_past_trigger: number;
  days_past_legal: number | null;
  days_behind: number | null;
  amount: number | string | null;
  tick_on: string | null;
  address_text: string | null;
  tenant_name: string | null;
};

export const MUST_COLUMNS =
  "must_id, rule_key, rule_version, rule_status, stage, state, record_kind, record_id, unit_id, task_id, owner_member_id, for_backstop, evidence, anchor_on, trigger_on, legal_due_on, legal_section, days_past_trigger, days_past_legal, days_behind, amount, tick_on, address_text, tenant_name";

export type MustDo = {
  id: string;
  rule: MustRule;
  version: number;
  shadow: boolean;
  stage: number;
  state: MustState;
  recordKind: MustDoRow["record_kind"];
  recordId: string;
  unitId: string | null;
  taskId: string | null;
  ownerId: string | null;
  /** Whose property it is, when the row says so: someone else's, or everyone's in a pod's list. */
  ownerName: string | null;
  /** Old enough that whoever covers for the managers sees it too, whoever owns it. */
  forBackstop: boolean;
  evidence: MustEvidence;
  anchorOn: string;
  triggerOn: string;
  legalDeadlineOn: string | null;
  legalSection: string | null;
  daysPastTrigger: number;
  /** Days past the legal deadline: 0 on the day, negative before it, null without one. */
  daysPastLegal: number | null;
  daysBehind: number | null;
  amount: number | null;
  tickOn: string | null;
  address: string | null;
  tenantName: string | null;
};

export type MustDos = { due: MustDo[]; soon: MustDo[]; paused: MustDo[]; waiting: MustDo[]; shadow: boolean };

export const noMustDos = (): MustDos => ({ due: [], soon: [], paused: [], waiting: [], shadow: false });

export function toMustDo(r: MustDoRow): MustDo {
  return {
    id: r.must_id,
    rule: r.rule_key,
    version: r.rule_version,
    shadow: r.rule_status !== "live",
    stage: r.stage,
    state: r.state,
    recordKind: r.record_kind,
    recordId: r.record_id,
    unitId: r.unit_id,
    taskId: r.task_id,
    ownerId: r.owner_member_id,
    ownerName: null,
    forBackstop: r.for_backstop === true,
    evidence: r.evidence,
    anchorOn: r.anchor_on,
    triggerOn: r.trigger_on,
    legalDeadlineOn: r.legal_due_on,
    legalSection: r.legal_section,
    daysPastTrigger: r.days_past_trigger,
    daysPastLegal: r.days_past_legal,
    daysBehind: r.days_behind,
    amount: r.amount === null ? null : Number(r.amount),
    tickOn: r.tick_on,
    address: r.address_text,
    tenantName: r.tenant_name,
  };
}

/** At or past a legal deadline first (furthest past first), then most days past the agency's trigger, then a stable id. */
export function mustDoOrder(a: MustDo, b: MustDo): number {
  const legal = (m: MustDo) => (m.daysPastLegal !== null && m.daysPastLegal >= 0 ? m.daysPastLegal : -1);
  return legal(b) - legal(a) || b.daysPastTrigger - a.daysPastTrigger || a.id.localeCompare(b.id);
}

const byTrigger = (a: MustDo, b: MustDo) => a.triggerOn.localeCompare(b.triggerOn) || a.id.localeCompare(b.id);

/** The rows split by state, each part in its order. */
export function splitMustDos(rows: readonly MustDo[]): MustDos {
  const out = noMustDos();
  for (const m of rows) {
    out[m.state].push(m);
    if (m.shadow) out.shadow = true;
  }
  out.due.sort(mustDoOrder);
  out.paused.sort(mustDoOrder);
  out.soon.sort(byTrigger);
  out.waiting.sort(byTrigger);
  return out;
}

/** The must dos `keep` accepts, in the same order, and whether any of those is in shadow. */
export function keepOnly(must: MustDos, keep: (m: MustDo) => boolean): MustDos {
  const out = { due: must.due.filter(keep), soon: must.soon.filter(keep), paused: must.paused.filter(keep), waiting: must.waiting.filter(keep) };
  return { ...out, shadow: [...out.due, ...out.soon, ...out.paused, ...out.waiting].some((m) => m.shadow) };
}

/** How many days ahead Coming up looks. */
const COMING_UP_DAYS = 3;

/** What joins Must do in the next three days. */
export const soonWithin = (must: MustDos): MustDo[] => must.soon.filter((m) => m.daysPastTrigger >= -COMING_UP_DAYS);

/** The list item a must do stands for, or null for one with none: a tenancy whose final report is due has no item of its own. */
export function mustDoItemId(m: Pick<MustDo, "rule" | "recordId" | "taskId">): string | null {
  if (m.rule === "arrears") return `arrears:${m.recordId}`;
  if (m.rule === "inspection_report") return `inspection:${m.recordId}`;
  // A dispute stands for its own open task.
  if (m.rule === "dispute" && m.taskId) return `task:${m.taskId}`;
  return null;
}

/** The items the due must dos stand for, so the list below does not draw them again: moved up, never repeated. */
export function mustDoItemIds(must: MustDos): Set<string> {
  return new Set(must.due.flatMap((m) => mustDoItemId(m) ?? []));
}

/** Whose must dos a person's list shows: their own, or everyone's they share a pod with. */
export type MustScope = "mine" | "pod";
export const isMustScope = (v: unknown): v is MustScope => v === "mine" || v === "pod";
