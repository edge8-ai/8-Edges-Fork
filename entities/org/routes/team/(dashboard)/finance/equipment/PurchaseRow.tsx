"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Badge } from "@/kernel/ui/Badge";
import { formatDate, humanize } from "@/kernel/ui/format";
import { personName } from "@/kernel/config/people-name";
import type { Purchase } from "@/entities/org/lib/equipment-purchases";
import { invoiceMissing, purchaseStage, STAGE_LABEL } from "@/entities/org/lib/equipment-purchase-rules";
import type { MayProp } from "@/kernel/identity/may-prop";
import { markOrdered, openInvoice, uploadInvoice } from "./actions";

// One purchase on the accountant's list: mark it ordered once paid, then
// upload the red invoice PDF and its number when the vendor issues it.
export function PurchaseRow({ purchase: p, may }: { purchase: Purchase; may: MayProp }) {
  const canBuy = may["org.equipment-purchase"] === true;
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const stage = purchaseStage(p);

  async function run(act: () => Promise<{ ok: true } | { ok: false; error: string }>) {
    setBusy(true);
    setErr(null);
    const r = await act();
    setBusy(false);
    if (r.ok) router.refresh();
    else setErr(r.error);
  }

  async function open() {
    setErr(null);
    const r = await openInvoice(p.id);
    if (r.ok) window.open(r.url, "_blank", "noopener");
    else setErr(r.error);
  }

  return (
    <div className="admin-list-row">
      <div className="admin-list-main">
        <div className="admin-list-title">
          {humanize(p.type)} for {personName(p.person, "Unknown")}
        </div>
        <div className="admin-list-sub">
          {p.reason && `${p.reason} · `}
          {p.decided_at && `Approved ${formatDate(p.decided_at)}`}
          {p.needed_by && ` · needed by ${formatDate(p.needed_by)}`}
          {p.ordered_at && ` · ordered ${formatDate(p.ordered_at)}`}
          {p.invoice_number && ` · red invoice ${p.invoice_number}`}
        </div>
        {err && <div className="admin-alert admin-alert--err u-mt-2">{err}</div>}
        {canBuy && stage !== "approved" && invoiceMissing(p) && (
          <form
            className="u-row u-wrap u-gap-2 u-mt-2"
            onSubmit={(e) => {
              e.preventDefault();
              const data = new FormData(e.currentTarget);
              void run(() => uploadInvoice(p.id, data));
            }}
          >
            <input className="admin-input" name="number" placeholder="Red invoice number" aria-label="Red invoice number" required />
            <input className="admin-input" name="file" type="file" accept="application/pdf" aria-label="Red invoice PDF" required />
            <button type="submit" className="admin-btn admin-btn--sm admin-btn--primary" disabled={busy}>
              Upload red invoice
            </button>
          </form>
        )}
      </div>
      <div className="admin-list-aside">
        <Badge tone={stage === "approved" ? "warn" : "neutral"}>{STAGE_LABEL[stage]}</Badge>
        {invoiceMissing(p) && <Badge tone="warn">Red invoice missing</Badge>}
        {canBuy && p.invoice_file_path && (
          <button type="button" className="admin-btn admin-btn--sm" onClick={open}>
            Open red invoice
          </button>
        )}
        {canBuy && stage === "approved" && (
          <button type="button" className="admin-btn admin-btn--sm admin-btn--primary" disabled={busy} onClick={() => run(() => markOrdered(p.id))}>
            Mark ordered (paid)
          </button>
        )}
      </div>
    </div>
  );
}
