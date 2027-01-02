"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requirePermission } from "@/kernel/identity/access-request";
import {
  ACCRUAL_CADENCES,
  COUNTS_FROM,
  LEAVE_TYPES,
  YEAR_BASES,
  getLeavePolicy,
  tiersSchema,
  type LeavePolicySummary,
} from "@/entities/time-off";
import { recordPolicyEdit, reviewPolicyEdit, type PolicyReview } from "@/entities/time-off/lib/policy-edit";
import { updateLeavePolicies } from "@/entities/time-off/lib/writes";
import { orError } from "@/kernel/data/read";
import type { Result } from "@/kernel/data/result";

export type PolicyInput = {
  name: string;
  yearBasis: string;
  cadence: string;
  hoursPerDay: number;
  minIncrementHours: number;
  carryCapHours: number | null;
  bankLeaveTypes: string[];
  honourImportedBalance: boolean;
  countsFrom: string;
  policyText: string;
  tiers: { fromYear: number; hoursPerYear: number }[];
};

const inputSchema = z.object({
  name: z.string().trim().min(1, "Give the policy a name.").max(120),
  yearBasis: z.enum(YEAR_BASES),
  cadence: z.enum(ACCRUAL_CADENCES),
  hoursPerDay: z.number().positive().max(24),
  minIncrementHours: z.number().positive().max(24),
  carryCapHours: z.number().min(0).nullable(),
  bankLeaveTypes: z.array(z.enum(LEAVE_TYPES)).min(1, "Pick at least one leave type for the bank."),
  honourImportedBalance: z.boolean(),
  countsFrom: z.enum(COUNTS_FROM),
  policyText: z.string().max(20_000),
  tiers: tiersSchema,
});

type PolicyValues = z.infer<typeof inputSchema>;

function parsePolicy(input: PolicyInput): { ok: true; values: PolicyValues } | { ok: false; error: string } {
  const parsed = inputSchema.safeParse(input);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    return { ok: false, error: first ? `${first.path.join(".") || "input"}: ${first.message}` : "Invalid input." };
  }
  const v = parsed.data;
  if (v.cadence !== "none" && v.tiers.length === 0)
    return { ok: false, error: "An accruing policy needs at least one entitlement tier." };
  const years = v.tiers.map((t) => t.fromYear);
  if (new Set(years).size !== years.length) return { ok: false, error: "Each tier needs a different starting year." };
  return {
    ok: true,
    values: {
      ...v,
      policyText: v.policyText.trim() === "" ? "" : v.policyText,
      tiers: [...v.tiers].sort((a, b) => a.fromYear - b.fromYear),
    },
  };
}

// The policy as these values would leave it.
function edited(policy: LeavePolicySummary, v: PolicyValues): LeavePolicySummary {
  return {
    ...policy,
    name: v.name,
    policyText: v.policyText || null,
    honourImportedBalance: v.honourImportedBalance,
    countsFrom: v.countsFrom,
    accrual: {
      yearBasis: v.yearBasis,
      cadence: v.cadence,
      tiers: v.tiers,
      hoursPerDay: v.hoursPerDay,
      minIncrementHours: v.minIncrementHours,
      carryCapHours: v.carryCapHours,
      bankLeaveTypes: v.bankLeaveTypes,
    },
  };
}

const UNREAD_POLICY = "This policy could not be read. Try again.";
const UNREAD_BALANCES = "The balances could not be read, so nothing was saved. Try again.";

// The review, or null when a balance could not be read; the reason goes to the log.
async function reviewed(before: LeavePolicySummary, after: LeavePolicySummary): Promise<PolicyReview | null> {
  const { data, error } = await orError(reviewPolicyEdit(before, after));
  if (error) {
    console.error("[time-off] policy review failed:", error.message);
    return null;
  }
  return data;
}

// What this edit would change, before anything is saved (O1.175).
export async function reviewPolicy(
  id: string,
  input: PolicyInput,
): Promise<{ ok: true; review: PolicyReview } | { ok: false; error: string }> {
  await requirePermission("time-off.manage");
  if (!id) return { ok: false, error: "Missing policy." };
  const parsed = parsePolicy(input);
  if (!parsed.ok) return parsed;
  const policy = await getLeavePolicy(id);
  if (!policy) return { ok: false, error: UNREAD_POLICY };
  const review = await reviewed(policy, edited(policy, parsed.values));
  return review ? { ok: true, review } : { ok: false, error: UNREAD_BALANCES };
}

// Rewrites a policy's rules and text. Every page that shows a balance under
// this policy recomputes on its next render, so the paths are revalidated
// rather than any figure stored. An edit to a policy that approves itself is
// also recorded, and is not saved when its effect cannot be worked out.
export async function savePolicy(id: string, input: PolicyInput): Promise<Result> {
  const { user } = await requirePermission("time-off.manage");
  if (!id) return { ok: false, error: "Missing policy." };
  const parsed = parsePolicy(input);
  if (!parsed.ok) return parsed;
  const v = parsed.values;

  const before = await getLeavePolicy(id);
  if (!before) return { ok: false, error: UNREAD_POLICY };
  const after = edited(before, v);
  const review = before.autoApprove ? await reviewed(before, after) : null;
  if (before.autoApprove && !review) return { ok: false, error: UNREAD_BALANCES };

  const { error } = await updateLeavePolicies({
    name: v.name,
    year_basis: v.yearBasis,
    accrual_cadence: v.cadence,
    hours_per_day: v.hoursPerDay,
    min_increment_hours: v.minIncrementHours,
    carry_cap_hours: v.carryCapHours,
    bank_leave_types: v.bankLeaveTypes,
    honour_imported_balance: v.honourImportedBalance,
    counts_from: v.countsFrom,
    policy_text: v.policyText || null,
    tiers: v.tiers,
    updated_at: new Date().toISOString(),
  }).eq("id", id);
  if (error) return { ok: false, error: error.message };
  if (review && review.changes.length > 0) {
    await recordPolicyEdit({
      before,
      after,
      changes: review.changes,
      moved: review.moved,
      members: review.members,
      actor: user.email,
    });
  }

  revalidatePath("/admin/operations/time-off/policies");
  revalidatePath(`/admin/operations/time-off/policies/${id}`);
  revalidatePath("/admin/operations/time-off/history");
  revalidatePath("/team/time-off");
  revalidatePath("/portal/time-off");
  return { ok: true };
}
