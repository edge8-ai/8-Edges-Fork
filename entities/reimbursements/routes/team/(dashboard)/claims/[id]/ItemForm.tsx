"use client";

import { useRef, useState, useTransition } from "react";
import { boughtInVietnamByDefault } from "@/entities/reimbursements/lib/claim-rules";
import type { RebillCompany } from "@/entities/reimbursements/lib/rebill-companies";
import type { MayProp } from "@/kernel/identity/may-prop";
import { emptyFilled, fillFromReading, type FilledField, type ReadFields } from "@/entities/reimbursements/lib/form-fill";
import { isLoneDeduction } from "@/entities/reimbursements/lib/join-rules";
import type { MyItem } from "@/entities/reimbursements/lib/my-claims";
import type { OwnerRemoval } from "@/entities/reimbursements/lib/retention-rules";
import { addOwnItem, updateOwnItem } from "../actions";
import { FileBox } from "./FileBox";
import { draftOf, FILLED_BY, inputOf, type Draft } from "./item-draft";
import { ItemFields } from "./ItemFields";
import { RebillField } from "./RebillField";
import { RemoveItem } from "./RemoveItem";
import { useFormFiles, type FormFile } from "./useFormFiles";

// One receipt's fields: what it was, the seller, the date, the category, the
// amount in the currency it was paid in, and whether it was bought in
// Vietnam, and how it was paid. The same form adds an item and changes one. A receipt in another
// currency is converted to VND at the bank's selling rate on its date (RB.10);
// what the person's bank or card actually deducted, when they enter it or the
// AI reads it from the bank deduction (RB.20), wins. RB.11
// adds the rebill tag: tick it and name the client the receipt is to be
// billed to (RebillField). O1.164 (prototype approved 24 Dec 2026) adds the
// photo or file of the payment, which is read to fill in the fields still
// empty, and Notes for the checker. A file read as a bank transfer asks why
// there is no receipt, because that reason is what lets it stand as the proof
// (O1.161).

export function ItemForm({
  claimId,
  item,
  companies,
  removal,
  may,
  onEntry,
  onDone,
}: {
  claimId: string;
  item?: MyItem;
  companies: RebillCompany[];
  removal: OwnerRemoval;
  may: MayProp;
  /** The receipt a new entry's file started, for the list to leave out while this form holds it (useFormFiles). */
  onEntry?: (itemId: string | null) => void;
  onDone: () => void;
}) {
  const [d, setD] = useState<Draft>(() => draftOf(item));
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  // The form as it stands now: a reading lands seconds after its file was picked, and must fill what is empty then.
  const latest = useRef(d);
  const filled = useRef<FilledField[]>([]);
  const change = (next: (prev: Draft) => Draft) => {
    latest.current = next(latest.current);
    setD(latest.current);
  };
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => {
    filled.current = filled.current.filter((f) => f !== FILLED_BY[k]);
    change((prev) => ({ ...prev, [k]: v }));
  };
  const box = useFormFiles({
    claimId,
    item,
    removal,
    may,
    onEntry: onEntry ?? (() => {}),
    onRead: (read: ReadFields, transfer: boolean) => {
      const { form, ...what } = fillFromReading(latest.current, read, transfer);
      filled.current = what.filled;
      change(() => form);
      return what;
    },
    onTakenOff: () => {
      change((prev) => emptyFilled(prev, filled.current));
      filled.current = [];
    },
  });
  const transfer = isLoneDeduction(box.files.map((f) => ({ kind: f.kind, replacedAt: null })));
  const id = (name: string) => `${item?.id ?? "new"}-${name}`;
  const save = () =>
    start(async () => {
      setError(null);
      const typed = inputOf(d, transfer);
      if (!typed.ok) return setError(typed.error);
      // Every field is right before a file is refiled, so a refused save leaves the files as they were.
      const kinds = await box.saveKinds();
      if (!kinds.ok) return setError(kinds.error);
      // A new entry with a file is already a receipt on the claim (useFormFiles); the form is saved over it.
      const target = item?.id ?? box.entryId;
      const res = target ? await updateOwnItem(claimId, target, typed.input) : await addOwnItem(claimId, typed.input);
      if (!res.ok) return setError(res.error);
      onDone();
    });

  const cancel = () =>
    start(async () => {
      const gone = await box.abandon();
      if (!gone.ok) return setError(gone.error);
      onDone();
    });

  const unjoin = (file: FormFile) =>
    start(async () => {
      if (!(await box.unjoin(file))) return;
      // What the bank took went with the transfer, so it is no longer what this receipt is paid.
      if (file.savedKind === "bank_deduction") set("chargedVnd", "");
    });

  if (!may["reimbursements.mine"]) return null;

  return (
    <div className="u-stack u-gap-4">
      <FileBox box={box} saved={item !== undefined} removal={removal} pending={pending} may={may} onUnjoin={unjoin} />
      {transfer && (
        <div className="admin-field">
          <label className="admin-label" htmlFor={id("why")}>No receipt? Write why</label>
          <textarea
            id={id("why")}
            className="admin-textarea"
            rows={3}
            value={d.lostReceiptNote}
            placeholder="Only if there is no receipt. The checker sees this highlighted."
            onChange={(e) => set("lostReceiptNote", e.target.value)}
          />
          <span className="admin-hint">With a reason, this transfer stands as the proof and the claim can be submitted without a receipt.</span>
        </div>
      )}
      <ItemFields d={d} id={id} set={set} onCurrency={(currency) => change((prev) => ({ ...prev, currency, boughtInVietnam: boughtInVietnamByDefault(currency) }))} />
      {!transfer && !d.boughtInVietnam && (
        <div className="admin-field">
          <label className="admin-label" htmlFor={id("lost")}>Lost the receipt? Write why</label>
          <textarea
            id={id("lost")}
            className="admin-textarea"
            value={d.lostReceiptNote}
            placeholder="Only if there is no receipt. The checker sees this highlighted."
            onChange={(e) => set("lostReceiptNote", e.target.value)}
          />
        </div>
      )}
      <div className="admin-field">
        <label className="admin-label" htmlFor={id("notes")}>Notes (optional)</label>
        <textarea id={id("notes")} className="admin-textarea" rows={4} maxLength={2000} value={d.notes} onChange={(e) => set("notes", e.target.value)} />
        <span className="admin-hint">Anything the fields above do not say. The checker sees it.</span>
      </div>
      <RebillField
        id={id("rebill")}
        rebill={d.rebill}
        companyId={d.rebillCompanyId}
        companies={companies}
        onRebill={(rebill) => set("rebill", rebill)}
        onCompany={(companyId) => set("rebillCompanyId", companyId)}
      />
      {error && (
        <div className="admin-alert admin-alert--err" role="alert">
          {error}
        </div>
      )}
      <div className="u-row u-between u-items-center u-wrap u-gap-2">
        <div className="admin-form-actions">
          <button type="button" className="admin-btn admin-btn--primary" disabled={pending || box.sending !== null} onClick={save}>
            {pending ? "Saving…" : item ? "Save receipt" : "Add receipt"}
          </button>
          <button type="button" className="admin-btn" disabled={pending} onClick={cancel}>
            Cancel
          </button>
        </div>
        {item && removal && <RemoveItem claimId={claimId} item={item} removal={removal} may={may} label="Remove receipt" className="admin-btn admin-btn--danger" />}
      </div>
    </div>
  );
}
