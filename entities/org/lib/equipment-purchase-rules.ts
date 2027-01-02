// The rules of an equipment purchase, pure so they are tested without a
// database (Dave, 2026-11-28; the equipment purchase process plan).
//
// A request is decided by the equipment approver, ordered and paid by the
// accountant by company bank transfer, delivered and recorded by an admin, and
// closed out when the red invoice (hóa đơn đỏ) PDF is on file. Delivery does
// not wait for the invoice: vendors often issue it later.
import { addDays, businessDate, diffDays, workdaysBefore } from "@/kernel/config/dates";

export type PurchaseFacts = {
  status: string;
  created_at: string;
  decided_at: string | null;
  ordered_at: string | null;
  equipment_id: string | null;
  invoice_file_path: string | null;
};

export type PurchaseStage = "pending" | "approved" | "ordered" | "fulfilled" | "declined";

/** Where a request stands. "ordered" is an approved request the accountant has paid. */
export function purchaseStage(r: Pick<PurchaseFacts, "status" | "ordered_at">): PurchaseStage {
  if (r.status === "approved") return r.ordered_at ? "ordered" : "approved";
  if (r.status === "pending" || r.status === "fulfilled" || r.status === "declined") return r.status;
  return "pending";
}

export const STAGE_LABEL: Record<PurchaseStage, string> = {
  pending: "Waiting for a decision",
  approved: "Approved, to order",
  ordered: "Ordered",
  fulfilled: "Delivered",
  declined: "Declined",
};

/** Whether a request still needs its red invoice PDF: anything ordered or delivered without one. */
export function invoiceMissing(r: PurchaseFacts): boolean {
  const stage = purchaseStage(r);
  return (stage === "ordered" || stage === "fulfilled") && !r.invoice_file_path;
}

/** The thresholds Dave set on 2026-11-28. Working days are Monday to Friday. */
export const STALL = { decideWorkdays: 3, orderWorkdays: 5, deliverDays: 14, invoiceDays: 14 } as const;

export type Stall = "decide" | "order" | "deliver" | "invoice";

export const STALL_LINE: Record<Stall, string> = {
  decide: "waiting for your decision",
  order: "approved, not ordered yet",
  deliver: "ordered, not delivered yet",
  invoice: "delivered, red invoice not uploaded",
};

/** The Saigon calendar date a timestamp falls on (a date alone is already one). */
const day = (iso: string) => (iso.length === 10 ? iso : businessDate(iso));

/**
 * Why a request has stalled on `today` (YYYY-MM-DD, Saigon), or null. Each
 * clock starts at the step before: the request, the decision, the order. The
 * invoice clock starts at the order too, because a delivered item's red
 * invoice is owed from the payment.
 */
export function stallOf(r: PurchaseFacts, today: string): Stall | null {
  switch (purchaseStage(r)) {
    case "pending":
      return day(r.created_at) <= workdaysBefore(today, STALL.decideWorkdays) ? "decide" : null;
    case "approved":
      return r.decided_at && day(r.decided_at) <= workdaysBefore(today, STALL.orderWorkdays) ? "order" : null;
    case "ordered":
      return r.ordered_at && diffDays(day(r.ordered_at), today) >= STALL.deliverDays ? "deliver" : null;
    case "fulfilled":
      if (r.invoice_file_path || !r.ordered_at) return null;
      return day(r.ordered_at) <= addDays(today, -STALL.invoiceDays) ? "invoice" : null;
    default:
      return null;
  }
}

/** What the requester is told when their request is approved. */
export function requesterApprovalText(input: { greeting: string; item: string; accountant: string | null }): string {
  const who = input.accountant ?? "the accountant";
  return (
    `Hi ${input.greeting}, your ${input.item} request is approved. ` +
    `Please work with ${who} to order it: ${who} pays the vendor by company bank transfer, ` +
    `and the vendor needs to issue a red invoice (hóa đơn đỏ) in Edge8's name. ` +
    `Please don't pay for it yourself or claim it as a reimbursement.`
  );
}

/** What the accountant is told when a request is approved. */
export function accountantApprovalText(input: { greeting: string; requester: string; item: string; reason: string | null; neededBy: string | null; url: string }): string {
  return [
    `Hi ${input.greeting}, an equipment purchase is approved: ${input.item} for ${input.requester}.`,
    input.reason ? `Reason: ${input.reason}` : null,
    input.neededBy ? `Needed by ${input.neededBy}.` : null,
    `Please order it with ${input.requester}, pay the vendor by company bank transfer, and get the red invoice (hóa đơn đỏ) in Edge8's name. ` +
      `Mark it ordered once paid and upload the red invoice PDF when the vendor issues it: ${input.url}`,
  ]
    .filter(Boolean)
    .join("\n");
}

/** Monday's list for the approver; null when nothing is stalled. */
export function stalledDigestText(lines: { who: string; item: string; stall: Stall }[], url: string): string | null {
  if (lines.length === 0) return null;
  const rows = lines.map((l) => `• ${l.who}, ${l.item}: ${STALL_LINE[l.stall]}`);
  return [`${lines.length} equipment ${lines.length === 1 ? "request has" : "requests have"} stalled:`, ...rows, url].join("\n");
}
