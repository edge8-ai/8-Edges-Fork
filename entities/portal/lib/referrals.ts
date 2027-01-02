// Client-facing referral / affiliate view. A dedicated, reviewed helper in the
// same spirit as entities/portal/lib/invoices.ts. An affiliate can be the actor as a
// PERSON (affiliates.person_id) or on behalf of a COMPANY affiliate
// (affiliates.company_id) when the actor is that company's PRIMARY CONTACT
// (person_companies.is_primary) or holds the portal ADMIN role there. Those two
// gates are the ownership boundary — we never widen to contributors or viewers,
// or a junior member could redeem the company's commissions (IDOR). Portal
// admins already see the company's invoices, so its commissions sit at the same
// level. An affiliate sees only their own referral activity.
//
// Rate is a redemption CHOICE: 20% taken as work credit, or 10% as cash. A
// commission is pending until the affiliate chooses; the choice is what this
// surface lets them make.

import { mustRows, orError } from "@/kernel/data/read";
import { dealsReferredBy } from "@/entities/crm";
import { affiliateCodesOfPersonOrCompanies, primaryCompanyIdsOfPerson } from "@/entities/contacts";
import type { PortalActor } from "@/kernel/identity/portal-auth";
import { one } from "@/kernel/config/embedded";
import { commissionOfReferrer, commissionsForReferrer, recordCommissionRedemption, settledAs, type CommissionSettlement } from "@/entities/billing";
import { adminCompanyScope } from "@/entities/portal/lib/roles";

export const WORK_CREDIT_RATE = 0.2;
export const CASH_RATE = 0.1;

export type PortalReferralCommission = {
  id: string;
  sourceLabel: string;
  grossCents: number;
  redemptionChoice: "work_credit" | "cash" | null;
  commissionCents: number | null;
  paidOut: boolean;
  // How a settled commission was settled: a cash payout, or work credit applied
  // to the affiliate's Human Tokens. Null until a payout row is attached.
  settledAs: CommissionSettlement;
  workCreditCents: number; // what they'd get as 20% work credit
  cashCents: number; // what they'd get as 10% cash
  createdAt: string;
};

export type PortalReferredDeal = {
  id: string;
  title: string | null;
  companyName: string | null;
  status: string | null;
};

export type PortalReferrals = {
  code: string | null;
  commissions: PortalReferralCommission[];
  referredDeals: PortalReferredDeal[];
  pendingCount: number;
  workCreditTotalCents: number; // sum of chosen work_credit commissions
  cashTotalCents: number; // sum of chosen cash commissions
  unpaidCents: number; // chosen but not paid out
};

// Companies whose affiliate activity this actor owns: those where they are the
// PRIMARY contact, plus those where they hold the portal admin role.
// Deliberately nothing wider (no contributors, no viewers). This read and the
// next raise when they fail: an empty answer would tell an affiliate that they
// have no code and no commissions.
async function actorOwnedCompanyIds(actor: PortalActor): Promise<string[]> {
  const links = mustRows(await primaryCompanyIdsOfPerson(actor.personId), "[portal] primary companies");
  const primary = links.map((r) => r.company_id).filter(Boolean) as string[];
  return [...new Set([...primary, ...adminCompanyScope(actor)])];
}

// The affiliate rows this actor owns: their own person codes plus any company
// affiliate they are the primary contact or portal admin of.
async function actorAffiliateRows(actor: PortalActor): Promise<{ ids: string[]; activeCode: string | null; companyIds: string[] }> {
  const companyIds = await actorOwnedCompanyIds(actor);
  const rows = mustRows(await affiliateCodesOfPersonOrCompanies(actor.personId, companyIds), "[portal] affiliate codes");
  return {
    ids: rows.map((r) => r.id),
    activeCode: rows.find((r) => r.active)?.code ?? rows[0]?.code ?? null,
    companyIds,
  };
}

export async function getReferralsForActor(actor: PortalActor): Promise<PortalReferrals> {
  const { ids, activeCode, companyIds } = await actorAffiliateRows(actor);

  const [commissionsRead, dealsRead] = await Promise.all([
    commissionsForReferrer(ids),
    dealsReferredBy({ personId: actor.personId, companyIds, affiliateIds: ids }),
  ]);
  const commRows = mustRows(commissionsRead, "[portal] own commissions");
  const dealRows = mustRows(dealsRead, "[portal] referred deals");

  let pendingCount = 0;
  let workCreditTotalCents = 0;
  let cashTotalCents = 0;
  let unpaidCents = 0;

  const commissions: PortalReferralCommission[] = commRows.map((c) => {
    const choice = (c.redemption_choice as "work_credit" | "cash" | null) ?? null;
    if (choice == null) pendingCount += 1;
    else {
      const realized = c.commission_cents ?? 0;
      if (choice === "work_credit") workCreditTotalCents += realized;
      else cashTotalCents += realized;
      if (!c.payout_id) unpaidCents += realized;
    }
    return {
      id: c.id,
      sourceLabel: c.source_ref ? `Invoice ${c.source_ref}` : "Referral",
      grossCents: c.gross_cents,
      redemptionChoice: choice,
      commissionCents: c.commission_cents,
      paidOut: !!c.payout_id,
      settledAs: settledAs(c.payout_id, one(c.payout)?.method ?? null),
      workCreditCents: Math.round(c.gross_cents * WORK_CREDIT_RATE),
      cashCents: Math.round(c.gross_cents * CASH_RATE),
      createdAt: c.created_at,
    };
  });

  // A deal set aside (a rejected handoff, a deal demoted back to a lead) is
  // archived but keeps status open, because it was never won or lost
  // (CONTEXT.md, Handoff). To the referrer it is simply closed, not live.
  const referredDeals: PortalReferredDeal[] = dealRows.map((d) => ({
    id: d.id,
    title: d.title,
    companyName: one(d.companies)?.name ?? null,
    status: d.archived_at && d.status === "open" ? "closed" : d.status,
  }));

  return { code: activeCode, commissions, referredDeals, pendingCount, workCreditTotalCents, cashTotalCents, unpaidCents };
}

// "Not yours" and "could not look" are different answers, and only one of them
// is worth trying again.
const CHECK_FAILED = { ok: false, error: "Could not check your commissions. Try again." } as const;

// Ownership-checked redemption choice for a client's own commission. Confirms
// the commission hangs off one of THIS actor's affiliate codes before writing —
// an affiliate must never redeem another's commission (IDOR). Locked once paid.
export async function chooseRedemptionForActor(
  actor: PortalActor,
  commissionId: string,
  choice: "work_credit" | "cash",
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (choice !== "work_credit" && choice !== "cash") return { ok: false, error: "Invalid choice." };

  const affiliate = await orError(actorAffiliateRows(actor));
  if (affiliate.error) {
    console.error("[portal] redemption choice", affiliate.error.message);
    return CHECK_FAILED;
  }
  const { ids } = affiliate.data;
  if (ids.length === 0) return { ok: false, error: "No affiliate code on file." };

  const { data: comm, error: commError } = await commissionOfReferrer(commissionId, ids);
  if (commError) {
    console.error("[portal] affiliate_commissions read failed:", commError.message);
    return CHECK_FAILED;
  }
  if (!comm) return { ok: false, error: "Commission not found." };
  if (comm.payout_id) return { ok: false, error: "This commission has been paid out and can no longer be changed." };

  const rate = choice === "work_credit" ? WORK_CREDIT_RATE : CASH_RATE;
  const { error } = await recordCommissionRedemption(commissionId, {
    choice,
    rate,
    commissionCents: Math.round(comm.gross_cents * rate),
  });
  if (error) return { ok: false, error: error.message };
  return { ok: true };
}
