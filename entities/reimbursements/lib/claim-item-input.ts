// What the owner's receipt form may send for one claim item, and why it is
// refused: the fields on their own (the schema, and the rebill tag), then the
// fields beside the documents already on the item. The database is not read
// here; claim-items.ts saves what passes.
import { z } from "zod";
import { CLAIM_CATEGORIES } from "./categories";
import { PAID_HOW } from "./claim-labels";
import { isClaimCurrency } from "./currencies";
import { isLoneDeduction, joinedDeductionRefusal, LONE_IS_DONG, type JoinDocument } from "./join-rules";

const blankToNull = (v: string | null | undefined) => (v?.trim() ? v.trim() : null);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Why a rebill tag cannot be saved as sent, or null: a tag names the client it is billed to (RB.11). */
export function rebillRefusal(v: { rebill: boolean; rebillCompanyId: string | null }): string | null {
  if (!v.rebill) return null;
  if (!v.rebillCompanyId) return "Pick the client to rebill.";
  return UUID.test(v.rebillCompanyId) ? null : "That client was not found.";
}

/** One item as the owner's form sends it. `amount` is in the currency's minor units (whole dong for VND, cents for a dollar). */
export const ClaimItemInput = z
  .object({
    description: z.string().max(500, "Keep what it was under 500 characters.").nullish().transform(blankToNull),
    seller: z.string().max(200, "Keep the seller under 200 characters.").nullish().transform(blankToNull),
    boughtOn: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "Pick the date it was bought.")
      .nullish()
      .or(z.literal(""))
      .transform((v) => v || null),
    category: z.enum(CLAIM_CATEGORIES, { message: "Pick a category." }),
    amount: z.number({ message: "Enter the amount." }).int("Enter the amount in the currency's smallest unit.").positive("Enter the amount."),
    currency: z
      .string()
      .transform((v) => v.toLowerCase())
      .refine(isClaimCurrency, "Pick a currency."),
    // What the card actually charged in VND, for a receipt in another currency.
    chargedVnd: z.number().int("Enter whole dong, with no decimals.").positive("Enter the amount deducted from your bank.").nullish().transform((v) => v ?? null),
    boughtInVietnam: z.boolean(),
    lostReceiptNote: z.string().max(1000, "Keep the explanation under 1,000 characters.").nullish().transform(blankToNull),
    // How it was paid (AD.15): the owner's word, and optional, so the form's
    // empty choice stores null, as nobody having said.
    paidHow: z
      .enum(PAID_HOW)
      .nullish()
      .or(z.literal(""))
      .transform((v) => v || null),
    // The rebill tag (RB.11): a client is to be billed for this receipt. A tag
    // for the export, nothing more; it changes no amount and no rule.
    rebill: z.boolean().optional().default(false),
    rebillCompanyId: z.string().nullish().transform(blankToNull),
    // Free-form, for whoever checks the claim (O1.164). Nothing reads it to decide anything.
    notes: z.string().max(2000, "Keep the notes under 2,000 characters.").nullish().transform(blankToNull),
  })
  .superRefine((v, ctx) => {
    if (v.category === "other" && !v.description) ctx.addIssue({ code: "custom", path: ["description"], message: "Say what it was: Other needs an explanation." });
    const rebill = rebillRefusal(v);
    if (rebill) ctx.addIssue({ code: "custom", path: ["rebillCompanyId"], message: rebill });
  })
  // An untagged receipt names no company, so a client picked and then unticked
  // never rides along into the export.
  .transform((v) => (v.rebill ? v : { ...v, rebillCompanyId: null }));
export type ClaimItemInputType = z.input<typeof ClaimItemInput>;

/**
 * Why the form's answers do not fit the documents on the item, or null (O1.164,
 * once a typed item could carry a file). In Vietnam a reason for no receipt
 * stands only on a bank deduction on its own (O1.161), and that is always in
 * dong: joining it to a receipt reads its amount as dong. The schema cannot say either: it sees
 * what was typed, and what a file is lives on the file. Pure.
 */
export function documentsRefusal(v: z.output<typeof ClaimItemInput>, documents: JoinDocument[]): string | null {
  const lone = isLoneDeduction(documents);
  if (v.lostReceiptNote && v.boughtInVietnam && !lone) return "A lost receipt can be explained only for something bought abroad.";
  if (lone && v.lostReceiptNote && !v.description) return "Say what it was.";
  if (lone && v.currency !== "vnd") return LONE_IS_DONG;
  return joinedDeductionRefusal(documents, { currency: v.currency, paidVnd: v.chargedVnd });
}
