"use client";

import { DOCUMENT_KIND_LABEL, ITEM_DOCUMENT_KINDS, type DocumentKind } from "@/entities/reimbursements/lib/claim-labels";

// What a file is, set to what the AI read it as, which its owner can change
// (RB.26.6: the read is a default, never the last word). A photo is never a
// red invoice, so that choice is shown and disabled. Edit's list of files and
// the receipt form's file box (O1.164) offer the same picker.
export function KindPicker({
  filename,
  mimeType,
  kind,
  disabled,
  onKind,
}: {
  filename: string;
  mimeType: string | null;
  kind: DocumentKind;
  disabled: boolean;
  onKind: (kind: DocumentKind) => void;
}) {
  const pdf = mimeType === "application/pdf";
  return (
    <select className="admin-select u-w-auto" aria-label={`What ${filename} is`} value={kind} disabled={disabled} onChange={(e) => onKind(e.target.value as DocumentKind)}>
      {ITEM_DOCUMENT_KINDS.map((k) => (
        <option key={k} value={k} disabled={k === "red_invoice" && !pdf}>
          {k === "red_invoice" && !pdf ? "Red invoice (PDF only)" : DOCUMENT_KIND_LABEL[k]}
        </option>
      ))}
    </select>
  );
}
