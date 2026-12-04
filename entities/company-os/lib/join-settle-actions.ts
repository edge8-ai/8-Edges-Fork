"use server";

// The Joined by link card's writes (I2.299.5): Confirm and Remove. Both ask for
// access.manage first; the card is readable with access.explain, which shows
// the joiners without these buttons. The work is in join-settle.ts.
import { revalidatePath } from "next/cache";
import { requirePermission } from "@/kernel/identity/access-request";
import { confirmJoiner, ConfirmJoinerInput, removeJoiner, RemoveJoinerInput, type SettleResult } from "./join-settle";

function refresh() {
  revalidatePath("/admin/settings/access");
}

export async function confirmJoinerAction(raw: unknown): Promise<SettleResult> {
  const access = await requirePermission("access.manage");
  const input = ConfirmJoinerInput.safeParse(raw);
  if (!input.success) return { ok: false, error: input.error.issues[0]?.message ?? "Pick who to confirm." };
  const res = await confirmJoiner(access, input.data);
  refresh();
  return res;
}

export async function removeJoinerAction(raw: unknown): Promise<SettleResult> {
  const access = await requirePermission("access.manage");
  const input = RemoveJoinerInput.safeParse(raw);
  if (!input.success) return { ok: false, error: input.error.issues[0]?.message ?? "Say why they are removed." };
  const res = await removeJoiner(access, input.data);
  refresh();
  return res;
}
