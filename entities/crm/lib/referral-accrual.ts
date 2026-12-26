// A referrer's commission on what their referrals pay Edge8 through QuickBooks.
//
// It reads the ledger again after every sync instead of acting on
// `invoice.paid`, because this is money owed and that fact can be missed: it is
// stated once, its delivery is not retried, and an invoice raised and paid
// between two weekly passes never states it. Recording a commission twice is
// impossible (one per invoice, in the database), so the sweep repairs whatever
// an earlier pass missed and otherwise changes nothing.
import { recordReferralCommission } from "@/entities/billing";
import { earningAffiliateCodes } from "@/entities/contacts";
import { paidEdge8InvoicesOf } from "@/entities/finance";
import { recordAudit } from "@/kernel/audit/audit";
import { companyOs } from "@/kernel/data/supabase";
import { mustRows } from "@/kernel/data/read";
import type { EventPayload } from "@/kernel/events";

type ReferredDeal = {
  company_id: string | null;
  referrer_id: string | null;
  referrer_company_id: string | null;
  created_at: string;
};
type Code = { id: string; person_id: string | null; company_id: string | null };
type Referral = { affiliateId: string; since: string };

/**
 * Who referred each company, and since when. The oldest deal whose referrer
 * holds a code decides, so a later deal never moves a client to another
 * referrer. The referring company comes before the person, as it does on the
 * affiliates page.
 */
export function referralsByCompany(deals: ReferredDeal[], codes: Code[]): Map<string, Referral> {
  const referrals = new Map<string, Referral>();
  for (const deal of [...deals].sort((a, b) => a.created_at.localeCompare(b.created_at))) {
    if (!deal.company_id || referrals.has(deal.company_id)) continue;
    const code =
      codes.find((c) => deal.referrer_company_id && c.company_id === deal.referrer_company_id) ??
      codes.find((c) => deal.referrer_id && c.person_id === deal.referrer_id);
    if (code) referrals.set(deal.company_id, { affiliateId: code.id, since: deal.created_at.slice(0, 10) });
  }
  return referrals;
}

export async function accrueReferralCommissions({ entity }: EventPayload<"invoices.synced">): Promise<void> {
  if (entity !== "edge8") return;

  const [deals, codes] = await Promise.all([
    companyOs
      .from("deals")
      .select("company_id, referrer_id, referrer_company_id, created_at")
      .not("company_id", "is", null)
      .or("referrer_id.not.is.null,referrer_company_id.not.is.null"),
    earningAffiliateCodes(),
  ]);
  const referrals = referralsByCompany(
    mustRows(deals, "[crm/referral-accrual] referred deals"),
    mustRows(codes, "[crm/referral-accrual] affiliate codes"),
  );
  if (referrals.size === 0) return;

  const invoices = await paidEdge8InvoicesOf([...referrals.keys()]);
  const failed: string[] = [];
  for (const invoice of invoices) {
    const referral = invoice.company_id ? referrals.get(invoice.company_id) : undefined;
    // An invoice older than the referral was not brought in by it. Without this,
    // naming a referrer on an existing client's deal would credit its history.
    if (!referral || invoice.txn_date < referral.since) continue;
    try {
      const { outcome, commissionId } = await recordReferralCommission(invoice.id, referral.affiliateId);
      if (outcome === "no_usd_value") failed.push(`invoice ${invoice.id} has no USD value`);
      if (outcome !== "recorded" && outcome !== "credited") continue;
      await recordAudit({
        table: "affiliate_commissions",
        recordId: commissionId,
        operation: "insert",
        actor: "QuickBooks sync",
        newData: { invoice_id: invoice.id, affiliate_id: referral.affiliateId, outcome },
      });
    } catch (err) {
      failed.push(err instanceof Error ? err.message : String(err));
    }
  }
  // One bad invoice does not hold up the rest, but the delivery record must say
  // it failed: that is what the delivery check reports.
  if (failed.length > 0) throw new Error(`[crm/referral-accrual] ${failed.join("; ")}`);
}
