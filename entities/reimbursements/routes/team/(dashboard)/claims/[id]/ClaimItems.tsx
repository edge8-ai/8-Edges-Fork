"use client";

import type { MayProp } from "@/kernel/identity/may-prop";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Badge } from "@/kernel/ui/Badge";
import { CLAIM_CATEGORY_LABEL } from "@/entities/reimbursements/lib/categories";
import { PAID_HOW_LABEL } from "@/entities/reimbursements/lib/claim-labels";
import { joinTargets, loneKind, type JoinKind } from "@/entities/reimbursements/lib/join-rules";
import type { OwnerRemoval } from "@/entities/reimbursements/lib/retention-rules";
import type { MyItem } from "@/entities/reimbursements/lib/my-claims";
import { ItemValue, LostReceiptNote } from "@/entities/reimbursements/ui/ItemValue";
import type { RebillCompany } from "@/entities/reimbursements/lib/rebill-companies";
import { ItemTags, RemovedNote } from "@/entities/reimbursements/ui/ItemTags";
import { AmountsForm } from "./AmountsForm";
import { ItemDocuments } from "./ItemDocuments";
import { ItemForm } from "./ItemForm";
import { JoinToReceipt } from "./JoinToReceipt";
import { useOpenReceipt } from "./OpenReceipt";
import { ReceiptDrop } from "./ReceiptDrop";
import { ReceiptFlags } from "@/entities/reimbursements/ui/ReceiptFlags";

// The claim's receipts. While the claim is the owner's to change (draft, or
// sent back) files go in through the one drop zone, in any order, and each is
// read for what it is (RB.26). A row shows its files and one action, Edit; a
// bank deduction that came in on its own also shows "Paid for [receipt] Join",
// and a red invoice on its own "Red invoice for [receipt] Join"; nothing joins
// until its owner presses it. A bank deduction with no receipt to its name
// also offers "Write why instead", which opens the same Edit; once the reason
// is saved the row stands on its own and asks for nothing (O1.161). Edit holds
// the amounts, that reason, the files and Remove; a receipt typed by hand keeps the whole form, with a file
// or without one, because its fields are its owner's words (O1.164). Otherwise the receipts are shown as
// they were submitted. Once a claim has been submitted nothing on it is
// deleted (plan §10): a receipt taken off it stays, marked removed, and is
// never edited again, and `removal` says which way this claim takes one off.
export function ClaimItems({
  claimId,
  items,
  removal,
  companies,
  may,
}: {
  claimId: string;
  items: MyItem[];
  /** From `ownerCan(claim).remove`: null while the claim is not the owner's to change. */
  removal: OwnerRemoval;
  companies: RebillCompany[];
  /** What the viewer may do, passed on to the controls that call actions (ADR 0014). */
  may: MayProp;
}) {
  const editable = removal !== null;
  const router = useRouter();
  const { open: editing, setOpen: setEditing } = useOpenReceipt();
  // The receipt a new entry's file started (useFormFiles): the open form is where it is being written, so the list leaves
  // it out until the form closes. It shows again if the claim stops being the owner's to change, a submit in another tab say.
  const [entry, setEntry] = useState<string | null>(null);
  const listed = editable && editing === "new" ? items.filter((i) => i.id !== entry) : items;
  const done = () => {
    setEditing(null);
    setEntry(null);
    router.refresh();
  };
  // The receipts a lone row may join, nearest first; a removed receipt is never
  // offered. The join rules read each row's removal record as it is and hand
  // back these same rows, so the picker gets them without a copy or a lookup.
  const targetsFor = (item: MyItem, kind: JoinKind): MyItem[] => joinTargets(item, kind, items.filter((i) => i.id !== item.id));

  return (
    <div className="admin-list">
      {listed.length === 0 && <div className="admin-empty">No receipts yet.{editable ? " Add the first one below." : ""}</div>}
      {listed.map((item) => {
        const kind = loneKind(item.documents);
        const lone = kind === "bank_deduction";
        const open = editable && !item.removed;
        if (editing === item.id) {
          return (
            <div key={item.id} className="admin-list-row">
              <div className="admin-list-main">
                {item.documents.length > 0 && !item.typedByHand ? (
                  <AmountsForm claimId={claimId} item={item} companies={companies} removal={removal} may={may} onDone={done} />
                ) : (
                  <ItemForm claimId={claimId} item={item} companies={companies} removal={removal} may={may} onDone={done} />
                )}
              </div>
            </div>
          );
        }
        // A lone deduction whose owner wrote why there is no receipt is complete: it waits for no join.
        const explained = lone && Boolean(item.lostReceiptNote);
        const joinable = kind && open && !explained ? kind : null;
        const targets = joinable ? targetsFor(item, joinable) : [];
        return (
          <div key={item.id} className="admin-list-row">
            <div className="admin-list-main u-stack u-gap-1">
              <div className="admin-list-title">{explained ? (item.description ?? item.label) : item.label}</div>
              <div className="admin-list-sub">
                {explained ? (
                  <>
                    Bank deduction · {CLAIM_CATEGORY_LABEL[item.category]}
                    {item.seller ? ` · ${item.seller}` : ""}
                  </>
                ) : lone ? (
                  "Bank deduction"
                ) : (
                  <>
                    {CLAIM_CATEGORY_LABEL[item.category]}
                    {item.description && item.seller ? ` · ${item.description}` : ""}
                    {item.boughtInVietnam ? " · bought in Vietnam" : " · bought abroad"}
                    {item.paidHow && ` · ${PAID_HOW_LABEL[item.paidHow].toLowerCase()}`}
                  </>
                )}
              </div>
              {lone && joinable && (
                <span>
                  <Badge tone="warn">Not joined to a receipt</Badge>
                </span>
              )}
              <ItemTags item={item} />
              <LostReceiptNote item={item} />
              <RemovedNote removed={item.removed} />
              {item.declineReason && <div className="admin-alert admin-alert--err">Declined: {item.declineReason}</div>}
              {item.flags.length > 0 && <ReceiptFlags flags={item.flags} />}
              {item.notes && (
                <div className="admin-rb-notes">
                  <strong>Notes:</strong> {item.notes}
                </div>
              )}
              <ItemDocuments item={item} />
              {joinable && <JoinToReceipt key={targets.map((t) => t.id).join()} claimId={claimId} item={item} kind={joinable} targets={targets} may={may} />}
              {lone && joinable && (
                <span className="admin-hint">
                  No receipt for this payment?{" "}
                  <button type="button" className="admin-link-btn" onClick={() => setEditing(item.id)}>
                    Write why instead
                  </button>
                </span>
              )}
            </div>
            <div className="admin-list-aside admin-list-aside--wraps">
              <ItemValue item={item} declined={item.declined} />
              {lone && <span className="admin-list-sub u-nowrap">What your bank took</span>}
              {open && (
                <span className="u-row u-gap-1 u-items-start">
                  <button type="button" className="admin-btn admin-btn--sm" onClick={() => setEditing(item.id)}>
                    Edit
                  </button>
                </span>
              )}
            </div>
          </div>
        );
      })}
      {editable && (
        <div className="admin-list-row">
          <div className="admin-list-main">
            {editing === "new" ? (
              <ItemForm claimId={claimId} companies={companies} removal={removal} may={may} onEntry={setEntry} onDone={done} />
            ) : (
              <div className="u-stack u-gap-2">
                <ReceiptDrop claimId={claimId} />
                <button type="button" className="admin-btn u-w-auto" onClick={() => setEditing("new")}>
                  + Enter manually
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
