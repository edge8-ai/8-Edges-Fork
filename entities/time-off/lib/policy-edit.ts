// What a policy edit would do, worked out before it is saved, and the record of
// it afterwards (O1.175).
//
// Every balance is computed from a person's first day under the policy as it is
// now, so an edit moves past years as well as this one. The review runs the
// balance calculation twice, with the stored policy and with the edited one,
// and names whoever comes out different. The record is an audit_log row whose
// context holds the changes in words and how many balances moved, never whose.
//
// Both are for policies that approve themselves. A policy a person decides keeps
// the plain save it has always had.
import { recordAudit } from "@/kernel/audit/audit";
import { listAuditFor } from "@/kernel/audit/history-read";
import { personName } from "@/kernel/config/people-name";
import { orError, ReadFailure } from "@/kernel/data/read";
import { listLeavePolicyMembersWithEmail } from "@/kernel/data/team-members-lists";
import { hoursToDays } from "./balance";
import { getMemberLeave, type MemberLeave } from "./balances";
import { CADENCE_LABEL, COUNTS_FROM_LABEL, YEAR_BASIS_LABEL, formatNumber, leaveTypeName, type LeavePolicySummary } from "./policy";

const AUDIT_TABLE = "leave_policies";

/** One setting an edit changes, in words. `from` is null where the old value is too long to show. */
type PolicyChange = { label: string; from: string | null; to: string };

/** One member the edit touches. A balance is in days, and null when the policy gives them none. */
export type BalanceMove = {
  id: string;
  name: string;
  before: number | null;
  after: number | null;
  lostBefore: number;
  lostAfter: number;
};

export type PolicyReview = {
  changes: PolicyChange[];
  /** Whoever's balance, or days lost at the next cap, comes out different. */
  moves: BalanceMove[];
  /** How many of them have a different balance today. */
  moved: number;
  /** Everyone active on the policy, touched or not. */
  members: number;
  /** "Lost on 1 January", or "Lost at year end" when people's years end on different days. */
  lostLabel: string;
};

type PolicyMember = { id: string; name: string };

const plural = (n: number, unit: string) => `${formatNumber(n)} ${unit}${n === 1 ? "" : "s"}`;

// Each setting as the review names it. Two policies differ in a setting when
// these words differ, so what is compared is what is shown.
const SETTINGS: [label: string, show: (p: LeavePolicySummary) => string][] = [
  ["Name", (p) => p.name],
  ["Leave year", (p) => YEAR_BASIS_LABEL[p.accrual.yearBasis]],
  ["Accrual", (p) => CADENCE_LABEL[p.accrual.cadence]],
  ["Hours in a day", (p) => plural(p.accrual.hoursPerDay, "hour")],
  ["Smallest unit", (p) => plural(p.accrual.minIncrementHours, "hour")],
  ["Carry-over cap", (p) => (p.accrual.carryCapHours === null ? "no limit" : plural(p.accrual.carryCapHours, "hour"))],
  [
    "Entitlement",
    (p) =>
      p.accrual.tiers.map((t) => `${plural(t.hoursPerYear / p.accrual.hoursPerDay, "day")} from year ${t.fromYear}`).join(", ") || "none",
  ],
  ["Leave types that draw from the bank", (p) => p.accrual.bankLeaveTypes.map((t) => leaveTypeName(t, p.leaveTypes)).sort().join(", ")],
  ["Counts from", (p) => COUNTS_FROM_LABEL[p.countsFrom]],
  ["Opening balance imported on 6 July 2026", (p) => (p.honourImportedBalance ? "used" : "not used")],
];

/** The settings that differ between two versions of a policy, in the form's order. */
export function policyChanges(before: LeavePolicySummary, after: LeavePolicySummary): PolicyChange[] {
  const out: PolicyChange[] = [];
  for (const [label, show] of SETTINGS) {
    const from = show(before);
    const to = show(after);
    if (from !== to) out.push({ label, from, to });
  }
  if ((before.policyText ?? "") !== (after.policyText ?? "")) out.push({ label: "Policy text", from: null, to: "edited" });
  return out;
}

const remainingDays = (l: MemberLeave) =>
  l.balance ? hoursToDays(l.balance.remainingHours, l.policy?.accrual.hoursPerDay ?? 8) : null;
const lostDays = (l: MemberLeave) =>
  Math.max(0, hoursToDays(l.balance?.nextCapCheck?.atRiskHours ?? 0, l.policy?.accrual.hoursPerDay ?? 8));

/** Active members of a policy, by name. The raw result, because the policy page and the review treat a failure differently. */
export async function readPolicyMembers(
  policyId: string,
): Promise<{ members: PolicyMember[]; error: { message: string } | null }> {
  const { data, error } = await orError(listLeavePolicyMembersWithEmail(policyId, { statuses: ["active"], employment: "any" }));
  const members = (data ?? []).map((m) => ({ id: m.id, name: personName(m.people, "Team member") }));
  return { members: members.sort((a, b) => a.name.localeCompare(b.name)), error };
}

/**
 * What saving `after` over `before` would change. Raises a ReadFailure when
 * anyone's balance could not be read: a review that left them out would say
 * their balance stays the same.
 */
export async function reviewPolicyEdit(before: LeavePolicySummary, after: LeavePolicySummary): Promise<PolicyReview> {
  const { members, error } = await readPolicyMembers(before.id);
  if (error) throw new ReadFailure("[time-off] members of a policy", error.message);
  const ids = members.map((m) => m.id);
  const [now, then] = await Promise.all([getMemberLeave(ids), getMemberLeave(ids, undefined, { draft: after })]);

  const moves: BalanceMove[] = [];
  const capDates = new Set<string>();
  for (const m of members) {
    const a = now.get(m.id);
    const b = then.get(m.id);
    // getMemberLeave drops a member, or their policy, when it cannot read them.
    if (a?.policy?.id !== before.id || b?.policy?.id !== before.id) {
      throw new ReadFailure("[time-off] balances under a policy", "a member's policy could not be read");
    }
    for (const l of [a, b]) if (l.balance?.nextCapCheck) capDates.add(l.balance.nextCapCheck.date);
    const move = { ...m, before: remainingDays(a), after: remainingDays(b), lostBefore: lostDays(a), lostAfter: lostDays(b) };
    if (move.before !== move.after || move.lostBefore !== move.lostAfter) moves.push(move);
  }
  const [capDate] = capDates;
  const lostLabel =
    capDates.size === 1
      ? `Lost on ${new Date(`${capDate}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC" })}`
      : "Lost at year end";
  return {
    changes: policyChanges(before, after),
    moves,
    moved: moves.filter((m) => m.before !== m.after).length,
    members: members.length,
    lostLabel,
  };
}

/** Records a saved edit. The whole policy before and after is kept, so an edit can be put back. */
export async function recordPolicyEdit(input: {
  before: LeavePolicySummary;
  after: LeavePolicySummary;
  changes: PolicyChange[];
  moved: number;
  members: number | null;
  actor: string | null | undefined;
}): Promise<void> {
  await recordAudit({
    table: AUDIT_TABLE,
    recordId: input.before.id,
    operation: "update",
    actor: input.actor ?? null,
    oldData: { ...input.before },
    newData: { ...input.after },
    context: { changes: input.changes, balances_changed: input.moved, members: input.members },
  });
}

export type PolicyEdit = { id: string; at: string; who: string; changes: PolicyChange[]; balances: string };

/** A policy's recorded edits, newest first. Raises when they cannot be read. */
export async function listPolicyEdits(policyId: string): Promise<{ edits: PolicyEdit[]; hasMore: boolean }> {
  const { entries, hasMore } = await listAuditFor(AUDIT_TABLE, policyId);
  const edits = entries.map((e) => {
    const { changes, balances_changed: moved, members } = e.context as {
      changes?: PolicyChange[];
      balances_changed?: number;
      members?: number | null;
    };
    return {
      id: e.id,
      at: e.at,
      who: e.actor ?? "Unknown",
      changes: Array.isArray(changes) ? changes : [],
      balances: typeof moved !== "number" ? "—" : moved === 0 ? "None" : typeof members === "number" ? `${moved} of ${members}` : String(moved),
    };
  });
  return { edits, hasMore };
}
