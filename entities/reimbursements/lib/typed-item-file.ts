// The file on a receipt its owner typed by hand (O1.164): put one on a receipt
// that has none, and take it off again without losing what was typed. A new
// entry does not come through here: its file starts the receipt, as a dropped
// one does (claim-items `startDroppedReceipt`), and the form is saved over it.
//
// One file at a time. The reader reads a receipt once, while it has no reading
// (receipt-reading `onlyIfUnread`), so a second file beside the first would go
// unread; and taking the last file off clears its reading, so the next one is
// read, and the checker never sees what the AI read on a file that is gone.
//
// Not a "use server" file: the owner's actions call these after their guard.
import type { Result } from "@/kernel/data/result";
import { markReceiptFileReplaced, removeReceiptFile, startReceiptUpload } from "./claim-files";
import { droppedKind, REMOVED_STAYS } from "./claim-items";
import { ownerCan } from "./claim-rules";
import { openForOwner } from "./own-claims";
import { receiptWriteError } from "./receipt-freeze";
import { selectReimbursementClaimItems, selectReimbursementFiles } from "./reads";
import { updateReimbursementClaimItems } from "./writes";

type Refused = { ok: false; error: string };

/** A receipt's confirmed documents that still count: a replaced one stays on it and satisfies nothing. */
const currentFiles = (itemId: string) => selectReimbursementFiles("id").eq("claim_item_id", itemId).not("confirmed_at", "is", null).is("replaced_at", null);

/** Starts the upload of a file onto a typed receipt that has none. */
export async function startTypedItemFile(input: {
  itemId: string;
  personId: string;
  declared: { name: string; size: number; type: string };
}): Promise<{ ok: true; fileId: string; bucket: string; path: string; token: string } | Refused> {
  const item = await openForOwner({ itemId: input.itemId }, input.personId, "edit");
  if (!item.ok) return item;
  if (item.value.removed) return { ok: false, error: REMOVED_STAYS };
  const { data: files, error } = await currentFiles(input.itemId);
  if (error) return { ok: false, error: `Could not read the receipt's documents: ${error.message}` };
  if ((files ?? []).length > 0) return { ok: false, error: "This receipt already has a file. Remove it first." };
  // A receipt typed before typed_by_hand existed has no file and says false; with a file on it, only this keeps its whole form.
  const { data: marked, error: markError } = await updateReimbursementClaimItems({ typed_by_hand: true }).eq("id", input.itemId).eq("claim_id", item.value.claim.id).select("id");
  if (markError) return { ok: false, error: receiptWriteError(markError, `Could not add the file: ${markError.message}`) };
  if ((marked ?? []).length === 0) return { ok: false, error: "That receipt is no longer on the claim." };
  // A red invoice exists only in dong; a PDF for something paid abroad is its receipt.
  const kind = item.value.currency === "vnd" ? droppedKind(input.declared.type) : "receipt";
  return startReceiptUpload({ itemId: input.itemId, kind, personId: input.personId, declared: input.declared });
}

/**
 * Takes a file off a receipt and leaves the receipt. A draft never submitted
 * loses the file; a claim that was ever submitted keeps it, marked replaced
 * (plan §10). With no file left, what was read from it goes: the reading, its
 * warnings, and, in Vietnam, a reason for no receipt, which stands only on a
 * bank deduction (O1.161).
 */
export async function removeTypedItemFile(input: { fileId: string; personId: string }): Promise<Result> {
  const file = await openForOwner({ fileId: input.fileId }, input.personId, "edit");
  if (!file.ok) return file;
  const { itemId, claim } = file.value;
  const taken = ownerCan(claim).remove === "delete" ? await removeReceiptFile(input) : await markReceiptFileReplaced(input);
  if (!taken.ok) return taken;

  const stillThere = (why: string) => ({ ok: false as const, error: `The file is off, but what was read from it is still on the receipt (${why}). Save the receipt again.` });
  const { data: left, error } = await currentFiles(itemId);
  if (error) return stillThere(error.message);
  if ((left ?? []).length > 0) return { ok: true };
  const { data: item, error: itemError } = await selectReimbursementClaimItems("bought_in_vietnam").eq("id", itemId).eq("claim_id", claim.id).maybeSingle();
  if (itemError) return stillThere(itemError.message);
  const { error: clearError } = await updateReimbursementClaimItems({
    ai_reading: null,
    ai_flags: [],
    duplicate_of_item_id: null,
    ...(item?.bought_in_vietnam === true ? { lost_receipt_note: null } : {}),
  })
    .eq("id", itemId)
    .eq("claim_id", claim.id);
  return clearError ? stillThere(receiptWriteError(clearError, clearError.message)) : { ok: true };
}
