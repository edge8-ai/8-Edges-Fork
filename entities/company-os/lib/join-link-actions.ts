"use server";

// The Join links card's writes (I2.299.3): make a link, revoke a link. Both ask
// for access.manage first; the card is readable with access.explain, which
// shows the links without these buttons. The work is in join-links.ts.
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requirePermission } from "@/kernel/identity/access-request";
import { NewJoinLinkInput } from "./join-link-plan";
import { createJoinLink, revokeJoinLink, type JoinLink } from "./join-links";

function refresh() {
  revalidatePath("/admin/settings/access");
}

export async function createJoinLinkAction(raw: unknown): Promise<{ ok: true; link: JoinLink; address: string } | { ok: false; error: string }> {
  const access = await requirePermission("access.manage");
  const input = NewJoinLinkInput.safeParse(raw);
  if (!input.success) return { ok: false, error: input.error.issues[0]?.message ?? "Fill in the link." };
  const res = await createJoinLink(access, input.data);
  if (res.ok) refresh();
  return res;
}

export async function revokeJoinLinkAction(linkId: string): Promise<{ ok: true; message: string } | { ok: false; error: string }> {
  const access = await requirePermission("access.manage");
  const id = z.string().uuid().safeParse(linkId);
  if (!id.success) return { ok: false, error: "That link is not valid." };
  const res = await revokeJoinLink(access, id.data);
  if (res.ok) refresh();
  return res;
}
