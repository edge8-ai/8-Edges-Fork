import type { ClaimCategory } from "@/entities/reimbursements/lib/categories";
import type { ClaimItemInputType } from "@/entities/reimbursements/lib/claim-item-input";
import type { PaidHow } from "@/entities/reimbursements/lib/claim-labels";
import { boughtInVietnamByDefault } from "@/entities/reimbursements/lib/claim-rules";
import { minorFromTyped, typedFromMinor } from "@/entities/reimbursements/lib/currencies";
import type { FilledField } from "@/entities/reimbursements/lib/form-fill";
import { LONE_IS_DONG } from "@/entities/reimbursements/lib/join-rules";
import type { MyItem } from "@/entities/reimbursements/lib/my-claims";

// The receipt form's fields as they are typed (ItemForm), and what they are
// saved as. Text stays text until Save, so a half-typed amount is never
// rounded or lost under the person typing it.

export type Draft = {
  description: string;
  seller: string;
  boughtOn: string;
  category: ClaimCategory;
  amount: string;
  currency: string;
  /** What the bank or card deducted in VND, for a receipt in another currency; empty when not known. */
  chargedVnd: string;
  boughtInVietnam: boolean;
  lostReceiptNote: string;
  /** Empty when nobody has said. */
  paidHow: PaidHow | "";
  rebill: boolean;
  rebillCompanyId: string;
  notes: string;
};

export function draftOf(item?: MyItem): Draft {
  return {
    description: item?.description ?? "",
    seller: item?.seller ?? "",
    boughtOn: item?.boughtOn ?? "",
    category: item?.category ?? "transport",
    // A dropped receipt starts at 0, which means "no amount yet": the field shows empty.
    amount: item && item.amount > 0 ? typedFromMinor(item.amount, item.currency) : "",
    currency: item?.currency ?? "vnd",
    chargedVnd: item?.chargedVnd ? String(item.chargedVnd) : "",
    // A new receipt starts in dong, bought in Vietnam; picking another
    // currency moves it abroad (boughtInVietnamByDefault), and the person can
    // still change it.
    boughtInVietnam: item?.boughtInVietnam ?? boughtInVietnamByDefault("vnd"),
    lostReceiptNote: item?.lostReceiptNote ?? "",
    paidHow: item?.paidHow ?? "",
    rebill: item?.rebill ?? false,
    rebillCompanyId: item?.rebillCompany?.id ?? "",
    notes: item?.notes ?? "",
  };
}

/** Whole dong from what was typed: "1,840,000" and "1840000" are the same amount; empty is none. */
const dongOrNull = (typed: string) => (typed.trim() ? minorFromTyped(typed, "vnd") : null);

/** The form field behind each field a reading fills, so typing over one makes it the person's own. */
export const FILLED_BY: Partial<Record<keyof Draft, FilledField>> = { seller: "seller", boughtOn: "date", amount: "amount" };

/**
 * What the fields are saved as, or the first thing to put right. `transfer`
 * is whether a bank transfer is the only file, so it must stand on its own
 * (O1.161). Pure.
 */
export function inputOf(d: Draft, transfer: boolean): { ok: true; input: ClaimItemInputType } | { ok: false; error: string } {
  const amount = minorFromTyped(d.amount, d.currency);
  if (amount === null) return { ok: false, error: `Enter the amount in ${d.currency.toUpperCase()}${d.currency === "vnd" ? ", in whole dong" : ""}.` };
  const foreign = d.currency !== "vnd";
  const chargedVnd = foreign ? dongOrNull(d.chargedVnd) : null;
  if (foreign && d.chargedVnd.trim() && chargedVnd === null) return { ok: false, error: "Enter the amount deducted in whole dong." };
  if (transfer && foreign) return { ok: false, error: LONE_IS_DONG };
  if (transfer && d.lostReceiptNote.trim() && !d.description.trim()) return { ok: false, error: "Say what it was." };
  if (d.rebill && !d.rebillCompanyId) return { ok: false, error: "Pick the client to rebill." };
  const input: ClaimItemInputType = {
    description: d.description,
    seller: d.seller,
    boughtOn: d.boughtOn,
    category: d.category,
    amount,
    currency: d.currency,
    chargedVnd,
    boughtInVietnam: d.boughtInVietnam,
    // In Vietnam a reason stands only on a bank transfer on its own (O1.161).
    lostReceiptNote: transfer || !d.boughtInVietnam ? d.lostReceiptNote : "",
    paidHow: d.paidHow,
    rebill: d.rebill,
    rebillCompanyId: d.rebill ? d.rebillCompanyId : "",
    notes: d.notes,
  };
  return { ok: true, input };
}
