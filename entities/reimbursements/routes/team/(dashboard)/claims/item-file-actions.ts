"use server";

import { requirePermission } from "@/kernel/identity/access-request";
import { requireTeamMember } from "@/kernel/identity/team-auth";
import { zodIssuesToMessage } from "@/kernel/config/schemas";
import type { Result } from "@/kernel/data/result";
import { Declared, Id, refresh } from "@/entities/reimbursements/lib/action-inputs";
import { claimPaths } from "@/entities/reimbursements/lib/paths";
import { removeTypedItemFile, startTypedItemFile } from "@/entities/reimbursements/lib/typed-item-file";

// The photo or file on a receipt its owner typed by hand (O1.164), guarded as
// every other action on their own claims is (actions.ts).

/** Starts the upload of a file onto a receipt its owner typed and that has none (O1.164). The browser uploads, then confirms as any other. */
export async function startOwnItemFile(
  itemId: string,
  declared: { name: string; size: number; type: string },
): Promise<{ ok: true; fileId: string; bucket: string; path: string; token: string } | { ok: false; error: string }> {
  await requirePermission("reimbursements.mine");
  const actor = await requireTeamMember();
  const id = Id.safeParse(itemId);
  if (!id.success) return { ok: false, error: "Receipt not found." };
  const file = Declared.safeParse(declared);
  if (!file.success) return { ok: false, error: zodIssuesToMessage(file.error.issues) };
  return startTypedItemFile({ itemId: id.data, personId: actor.personId, declared: file.data });
}

/** Takes a file off a receipt its owner typed (O1.164), leaving the receipt: deleted from a draft never submitted, marked replaced on a claim that was. */
export async function removeOwnItemFile(claimId: string, fileId: string): Promise<Result> {
  await requirePermission("reimbursements.mine");
  const actor = await requireTeamMember();
  const id = Id.safeParse(fileId);
  if (!id.success) return { ok: false, error: "File not found." };
  const removed = await removeTypedItemFile({ fileId: id.data, personId: actor.personId });
  if (removed.ok) refresh(claimPaths(claimId));
  return removed;
}
