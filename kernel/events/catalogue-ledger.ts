// The invoice ledger's facts, part of the one vocabulary in catalogue.ts and
// split out only for the file-size cap.
import { z } from "zod";
import { calendarDate, cents } from "./catalogue-shapes";

export const LEDGER_EVENTS = {
  // An invoice's balance reached zero. Crm listens: the account becomes a
  // customer at the moment it pays, rather than only when a deal was won in the
  // pipeline. Finance works with no listener, and must, since finance sits
  // below crm and may not import it.
  //
  // `paidOn` is the day the ledger first saw the balance at zero, not the day
  // the money moved: QuickBooks is the source of truth and the mirror is a
  // weekly read of it, so the payment date is not a fact finance has. Named
  // for what it is so a subscriber never reports it as the settlement date.
  "invoice.paid": z.object({
    invoiceId: z.string().min(1),
    companyId: z.string().nullable(),
    dealId: z.string().nullable(),
    amountCents: cents,
    currency: z.string().min(1),
    paidOn: calendarDate,
    // The ledger's invoice number, so the inbox (S.3) can name the invoice.
    docNumber: z.string().min(1).nullable().optional(),
  }),

  // One company's QuickBooks mirror pass finished and the ledger is current.
  // For a subscriber that must not miss a payment: `invoice.paid` is stated
  // once, and never for an invoice raised and paid between two passes, so
  // whoever owes something on a payment reads the ledger again on this.
  "invoices.synced": z.object({
    entity: z.enum(["edge8", "aio"]),
  }),
} as const;
