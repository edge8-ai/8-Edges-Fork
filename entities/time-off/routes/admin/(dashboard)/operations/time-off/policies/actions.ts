"use server";

import { revalidatePath } from "next/cache";
import { companyOs } from "@/kernel/data/supabase";
import { requirePermission } from "@/kernel/identity/access-request";
import { getLeavePolicy } from "@/entities/time-off";
import { recordPolicyEdit } from "@/entities/time-off/lib/policy-edit";
import { updateLeavePolicies } from "@/entities/time-off/lib/writes";
import type { Result } from "@/kernel/data/result";

// Flip a leave policy between auto-approved and manual. This is the only write
// on the list page; the rules and the text are edited on the policy's own page.
// It changes nobody's balance today, only what counts as at risk, so it is
// recorded in the policy's edit history without a review (O1.175).
export async function setPolicyAutoApprove(id: string, autoApprove: boolean): Promise<Result> {
  const { user } = await requirePermission("time-off.manage");
  if (!id) return { ok: false, error: "Missing policy." };

  const before = await getLeavePolicy(id);
  if (!before) return { ok: false, error: "This policy could not be read. Try again." };
  const { error } = await updateLeavePolicies({ auto_approve: autoApprove })
    .eq("id", id);
  if (error) return { ok: false, error: error.message };
  if (before.autoApprove !== autoApprove) {
    const words = (auto: boolean) => (auto ? "auto-approved" : "manual approval");
    await recordPolicyEdit({
      before,
      after: { ...before, autoApprove },
      changes: [{ label: "Approval", from: words(before.autoApprove), to: words(autoApprove) }],
      moved: 0,
      members: null,
      actor: user.email,
    });
  }

  revalidatePath("/admin/operations/time-off/policies");
  revalidatePath(`/admin/operations/time-off/policies/${id}`);
  revalidatePath("/admin/operations/time-off/requests");
  return { ok: true };
}
