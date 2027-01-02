import type { MustDo, MustDoRow } from "../must";
import { toMustDo } from "../must";

// Invented properties, people and amounts, for the tests of everything that reads a must do.

/** A row of property_must_do: rent behind, the first notice due. */
export const mustRow = (id: string, over: Partial<MustDoRow> = {}): MustDoRow => ({
  must_id: id,
  rule_key: "arrears",
  rule_version: 1,
  rule_status: "live",
  stage: 1,
  state: "due",
  record_kind: "tenancy",
  record_id: `t-${id}`,
  unit_id: `unit-${id}`,
  task_id: null,
  owner_member_id: "m-1",
  for_backstop: false,
  evidence: "step_unticked",
  anchor_on: "2026-11-01",
  trigger_on: "2026-11-06",
  legal_due_on: null,
  legal_section: null,
  days_past_trigger: 4,
  days_past_legal: null,
  days_behind: 9,
  amount: "610.50",
  tick_on: null,
  address_text: "1 Example St, Sampleton VIC 3000",
  tenant_name: null,
  ...over,
});

export const mustDo = (id: string, over: Partial<MustDo> = {}): MustDo => ({ ...toMustDo(mustRow(id)), ...over });

/** A final report, two days before its legal deadline. */
export const finalReportDo = (over: Partial<MustDo> = {}): MustDo =>
  mustDo("f", {
    rule: "final_report",
    anchorOn: "2026-10-29",
    triggerOn: "2026-11-06",
    legalDeadlineOn: "2026-11-12",
    legalSection: "section 9",
    daysPastTrigger: 4,
    daysPastLegal: -2,
    daysBehind: null,
    amount: null,
    ...over,
  });
