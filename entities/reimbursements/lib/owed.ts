// What a leaver is still owed (O1.159): their own claims Edge8 may still pay,
// and the figure already approved. Someone who left the team with one of these
// keeps a read-only view of them, and the fact below is what gives it.
//
// The list is My claims' own loader, filtered, so a claim reads the same on
// both pages: the same status line, the same total, the same badge.
import { companyOs } from "@/kernel/data/supabase";
import { mustCount, mustRows } from "@/kernel/data/read";
import { actorDisplayName, GREETING_COLUMNS } from "@/kernel/config/people-name";
import { isUnpaid, UNPAID_CLAIM_STATUSES, type ClaimStatus } from "./claim-rules";
import { listMyClaims, type MyClaimSummary } from "./my-claims";
import { selectReimbursementClaims } from "./reads";

/**
 * Whether this person has a claim Edge8 may still pay. It decides whether a
 * leaver may sign in at all, so a failed read throws (A.12).
 */
export async function hasUnpaidClaims(personId: string): Promise<boolean> {
  const count = mustCount(
    await selectReimbursementClaims("id", { count: "exact", head: true }).eq("person_id", personId).in("status", UNPAID_CLAIM_STATUSES),
    "[reimbursements/owed] unpaid claims",
  );
  return count > 0;
}

/** This person's claims Edge8 may still pay, newest first. */
export async function listOwedClaims(personId: string): Promise<MyClaimSummary[]> {
  return keepUnpaid(await listMyClaims(personId));
}

export function keepUnpaid(claims: MyClaimSummary[]): MyClaimSummary[] {
  return claims.filter((c) => isUnpaid(c.status));
}

// Approved and in a run: the figure Finance has agreed to pay. A claim still
// being checked or sent back to be fixed may yet change, so it is not counted.
// Nor is a claim that settles an advance: its figure is what was spent against
// the advance, not what is paid out.
const AGREED: readonly ClaimStatus[] = ["approved", "in_run"];

/** What Edge8 has approved and not yet paid, in whole dong. */
export function approvedStillToPay(claims: MyClaimSummary[]): number {
  return claims.filter((c) => AGREED.includes(c.status) && c.figureWord === null).reduce((sum, c) => sum + c.totalVnd, 0);
}

/** Who the leaver's shell names in its account row: their own person record. */
export async function readOwedPerson(personId: string): Promise<{ name: string; email: string; avatarUrl: string | null }> {
  const rows = mustRows(
    await companyOs.from("people").select(`${GREETING_COLUMNS}, avatar_url`).eq("id", personId).limit(1),
    "[reimbursements/owed] person",
  );
  const p = rows[0];
  if (!p) return { name: "", email: "", avatarUrl: null };
  return { name: actorDisplayName(p), email: p.email, avatarUrl: p.avatar_url };
}
