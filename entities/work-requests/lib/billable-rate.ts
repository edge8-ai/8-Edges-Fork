import { orFallback } from "@/kernel/data/read";
import { teamMemberIdsOfPeople } from "@/kernel/data/team-members";
import { currentBillableRate } from "@/entities/finance";

// What a contractor's hour costs the client, for work-request billing. It moved
// here from company-os's client invoicing when finance took the invoicing and
// work-requests took the rest of the flow (ADR 0025; decided 2026-11-01).
/**
 * The contractor's current client-billable rate in USD cents, resolved via
 * team_members → compensation (comp_type 'billable', default 100% markup on
 * the internal hourly). `null` when no current billable row exists, when a read
 * fails, and for somebody with two team records: which one bills is not a guess
 * to make here.
 */
export async function billableRateCents(personId: string): Promise<number | null> {
  const members = await orFallback(teamMemberIdsOfPeople([personId], { statuses: "any" }), "[work-requests] billable rate", null);
  const [teamMemberId, ...others] = members?.get(personId) ?? [];
  if (!teamMemberId || others.length > 0) return null;
  const { data: comp, error: compErr } = await currentBillableRate(teamMemberId);
  if (compErr) return null;
  const cents = comp?.amount_cents;
  return typeof cents === "number" && cents > 0 ? cents : cents ? Number(cents) : null;
}
