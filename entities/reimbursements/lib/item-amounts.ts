// The amounts of a receipt, the one thing its owner types once its files are
// read (RB.26, 2026-11-06: "the only thing they can change is the
// numbers"). Seller, date and category come from the files; the owner
// corrects the amount on the receipt, in its currency, and what was paid to
// them in dong. A receipt carrying its bank deduction is paid what the bank
// took, always (RB.20), so that figure is required there; a receipt abroad
// without one is paid at the bank's selling rate on its date unless the owner
// types what the bank took; a dong receipt is its own amount. A lone bank
// deduction is a dong amount, and, when no receipt exists, the owner's reason
// why with what it was, its category and the client to rebill (O1.161): a
// transfer names none of those itself.
//
// In Vietnam a reason for no receipt stands only on a bank deduction on its
// own. No database check can say so, because what a file is lives in another
// table, so this save refuses the reason anywhere else and clears one a row no
// longer has a right to; refileDocument (file-kind.ts) clears it too, the join
// (item-joining.ts) refuses to take the transfer from under it, and the receipt
// form (claim-items.ts updateClaimItem) refuses it on the same rule.
//
// A receipt typed by hand keeps the full form (claim-items.ts updateClaimItem),
// with a file or without one: its owner's words are not the file's to give.
// Not a "use server" file: the owner's action calls it after its guard.
import { z } from "zod";
import { zodIssuesToMessage } from "@/kernel/config/schemas";
import type { Result } from "@/kernel/data/result";
import { refileAbroadInvoices } from "./claim-files";
import { CLAIM_CATEGORIES } from "./categories";
import { rebillRefusal } from "./claim-item-input";
import { itemValueWithRate, REMOVED_STAYS } from "./claim-items";
import { boughtInVietnamByDefault } from "./claim-rules";
import { isClaimCurrency } from "./currencies";
import { isLoneDeduction, joinedDeductionRefusal } from "./join-rules";
import { openForOwner } from "./own-claims";
import { receiptWriteError } from "./receipt-freeze";
import { selectReimbursementClaimItems, selectReimbursementFiles } from "./reads";
import { updateReimbursementClaimItems } from "./writes";

/** Why a lone bank deduction has no receipt, with what the transfer does not say about the purchase (O1.161). */
const NoReceipt = z
  .object({
    reason: z.string().trim().min(1, "Write why there is no receipt.").max(1000, "Keep the explanation under 1,000 characters."),
    description: z.string().trim().min(1, "Say what it was.").max(500, "Keep what it was under 500 characters."),
    category: z.enum(CLAIM_CATEGORIES, { message: "Pick a category." }),
    rebill: z.boolean(),
    rebillCompanyId: z.string().nullish().transform((v) => v?.trim() || null),
  })
  .superRefine((v, ctx) => {
    const rebill = rebillRefusal(v);
    if (rebill) ctx.addIssue({ code: "custom", path: ["rebillCompanyId"], message: rebill });
  });

/** The amounts as the Edit form sends them. `amount` is in the currency's minor units; `paidVnd` is whole dong, or none; `noReceipt` only for a lone bank deduction. */
export const ItemAmountsInput = z.object({
  amount: z.number({ message: "Enter the amount." }).int("Enter the amount in the currency's smallest unit.").positive("Enter the amount."),
  currency: z
    .string()
    .transform((v) => v.toLowerCase())
    .refine(isClaimCurrency, "Pick a currency."),
  paidVnd: z.number().int("Enter whole dong, with no decimals.").positive("Enter what the bank took.").nullish().transform((v) => v ?? null),
  noReceipt: NoReceipt.nullish().transform((v) => v ?? null),
});
export type ItemAmountsInputType = z.input<typeof ItemAmountsInput>;

/** Saves a receipt's amounts on one of the owner's claims while it may still be changed. */
export async function updateItemAmounts(input: { itemId: string; personId: string; amounts: ItemAmountsInputType }): Promise<Result> {
  const parsed = ItemAmountsInput.safeParse(input.amounts);
  if (!parsed.success) return { ok: false, error: zodIssuesToMessage(parsed.error.issues) };
  const opened = await openForOwner({ itemId: input.itemId }, input.personId, "edit");
  if (!opened.ok) return opened;
  if (opened.value.removed) return { ok: false, error: REMOVED_STAYS };
  const claimId = opened.value.claim.id;

  const { data: row, error } = await selectReimbursementClaimItems("currency, amount_cents, charged_vnd, bought_on, bought_in_vietnam, lost_receipt_note").eq("id", input.itemId).eq("claim_id", claimId).maybeSingle();
  if (error) return { ok: false, error: `Could not read the receipt: ${error.message}` };
  if (!row) return { ok: false, error: "That receipt is no longer on the claim." };
  const { data: files, error: filesError } = await selectReimbursementFiles("kind, replaced_at").eq("claim_item_id", input.itemId).not("confirmed_at", "is", null);
  if (filesError) return { ok: false, error: `Could not read the receipt's documents: ${filesError.message}` };
  const documents = (files ?? []).map((f) => ({ kind: String(f.kind), replacedAt: (f.replaced_at as string | null) ?? null }));

  const { amount, currency, paidVnd, noReceipt } = parsed.data;
  const lone = isLoneDeduction(documents);
  if (noReceipt && !lone) return { ok: false, error: "A reason for no receipt goes only with a bank deduction on its own. Reload and try again." };
  if (lone && currency !== "vnd") return { ok: false, error: "A bank deduction is in dong: enter what the bank took." };
  const joinedRefusal = joinedDeductionRefusal(documents, { currency, paidVnd });
  if (joinedRefusal) return { ok: false, error: joinedRefusal };

  // A receipt lost abroad that was joined to its deduction keeps its own amount beside the dong the bank took (RB.20), so
  // the dong typed here is what is paid, not what it cost. Such a row carries a reason, so it is never joined as a dong amount.
  const abroad = noReceipt && String(row.currency) !== "vnd" && row.charged_vnd !== null && row.charged_vnd !== undefined;
  const money = abroad
    ? { amount: Number(row.amount_cents), currency: String(row.currency), chargedVnd: amount }
    : { amount, currency, chargedVnd: currency === "vnd" ? null : paidVnd };
  const value = await itemValueWithRate({ ...money, boughtOn: (row.bought_on as string | null) ?? null }, input.personId);
  // A change of currency moves the receipt home or abroad, as a new receipt starts (claim-rules boughtInVietnamByDefault).
  // A transfer with no receipt stays where it was: the bank's dong does not say where the money was spent.
  const moved = currency !== String(row.currency) && !noReceipt;
  const inVietnam = moved ? boughtInVietnamByDefault(currency) : row.bought_in_vietnam === true;
  // The client to rebill was asked for with the reason, and Edit shows it only there, so it goes with the reason.
  const reasonGone = { lost_receipt_note: null, ...(row.lost_receipt_note ? { rebill: false, rebill_company_id: null } : {}) };
  const patch = {
    amount_cents: money.amount,
    currency: money.currency,
    ...value,
    ...(moved ? { bought_in_vietnam: inVietnam } : {}),
    ...(noReceipt
      ? {
          lost_receipt_note: noReceipt.reason,
          description: noReceipt.description,
          category: noReceipt.category,
          rebill: noReceipt.rebill,
          rebill_company_id: noReceipt.rebill ? noReceipt.rebillCompanyId : null,
        }
      : lone || inVietnam
        ? reasonGone
        : {}),
  };
  const { data: saved, error: saveError } = await updateReimbursementClaimItems(patch).eq("id", input.itemId).eq("claim_id", claimId).select("id");
  if (saveError) return { ok: false, error: receiptWriteError(saveError, `Could not save the amounts: ${saveError.message}`) };
  if ((saved ?? []).length === 0) return { ok: false, error: "That receipt is no longer on the claim." };
  if (moved && !boughtInVietnamByDefault(currency)) return refileAbroadInvoices({ itemId: input.itemId, claimId, personId: input.personId });
  return { ok: true };
}
