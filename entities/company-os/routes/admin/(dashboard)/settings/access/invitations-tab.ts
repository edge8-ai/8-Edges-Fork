// What Settings → Access's Invitations tab lists, read for page.tsx (AE.4,
// I2.299.5). The tab is page composition, so it lives beside the page: the
// pending invitations are access-invite-pending.ts's, the joiners
// join-settle.ts's, and this only puts them side by side and counts them.
import { loadInvitations } from "@/entities/company-os/lib/access-invite-pending";
import type { Invitation } from "@/entities/company-os/lib/access-invitations";
import { loadUnsettledJoiners, type JoinerRowView } from "@/entities/company-os/lib/join-settle";

/**
 * Everything the Invitations tab lists, and the count on its tab: pending
 * invitations plus unsettled joiners, so the tab says there is something to do
 * whichever of the two is waiting.
 */
export async function loadInvitationsTab(now = new Date()): Promise<{ invitations: Invitation[]; joiners: JoinerRowView[]; count: number }> {
  const [invitations, joiners] = await Promise.all([loadInvitations(now), loadUnsettledJoiners()]);
  return { invitations, joiners, count: invitations.length + joiners.length };
}
