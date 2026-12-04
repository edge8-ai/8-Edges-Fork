"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Badge } from "@/kernel/ui/Badge";
import { formatDate, humanize } from "@/kernel/ui/format";
import type { PendingRequest } from "@/entities/org/lib/equipment";
import type { DeliverableItem, Purchase } from "@/entities/org/lib/equipment-purchases";
import { invoiceMissing, purchaseStage, STAGE_LABEL } from "@/entities/org/lib/equipment-purchase-rules";
import { decideEquipmentRequest, fulfilEquipmentRequest } from "./actions";
import { personName } from "@/kernel/config/people-name";
import type { MayProp } from "@/kernel/identity/may-prop";

// Open asks from /team, above the register, and the purchases they became
// (Dave, 2026-11-28). Only the equipment approver sees Approve and Decline. An
// approved request is ordered and paid by the accountant on
// /team/finance/equipment; once it is ordered, an admin adds the delivered
// item to the register and picks it here, which assigns it and closes the
// request.
export function RequestsPanel({
  requests,
  purchases,
  items,
  may,
}: {
  requests: PendingRequest[];
  purchases: Purchase[];
  items: DeliverableItem[];
  may: MayProp;
}) {
  const canDecide = may["org.equipment-approve"] === true;
  const canDeliver = may["org.operations"] === true;
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [declining, setDeclining] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [picked, setPicked] = useState<Record<string, string>>({});

  if (requests.length === 0 && purchases.length === 0) return null;

  async function run(id: string, act: () => Promise<{ ok: true } | { ok: false; error: string }>) {
    setBusy(id);
    setErr(null);
    const r = await act();
    setBusy(null);
    if (r.ok) {
      setDeclining(null);
      setNote("");
      router.refresh();
    } else setErr(r.error);
  }

  return (
    <div className="admin-card admin-section-card u-mb-4">
      {err && <div className="admin-alert admin-alert--err u-mb-3">{err}</div>}
      {requests.length > 0 && (
        <>
          <div className="admin-shelf-heading u-mb-3">
            Equipment requests
            <Badge tone="warn">{requests.length} open</Badge>
          </div>
          <ul className="u-stack u-gap-3 u-m-0 u-p-0 u-list-plain u-mb-4">
            {requests.map((r) => (
              <li key={r.id} className="u-row u-wrap u-between u-gap-3 admin-quote">
                <div className="u-min-0">
                  <div className="admin-cell-strong">
                    {personName(r.person, "Unknown")} · {humanize(r.type)}
                  </div>
                  {r.reason && <div className="u-sm">{r.reason}</div>}
                  <div className="admin-cell-muted u-sm">
                    Asked {formatDate(r.created_at)}
                    {r.needed_by && ` · needed by ${formatDate(r.needed_by)}`}
                  </div>
                </div>
                {canDecide ? (
                  declining === r.id ? (
                    <div className="u-row u-wrap u-gap-2">
                      <input
                        className="admin-input"
                        placeholder="Why, for the requester"
                        value={note}
                        onChange={(e) => setNote(e.target.value)}
                        aria-label="Reason for declining"
                      />
                      <button type="button" className="admin-btn admin-btn--sm" onClick={() => setDeclining(null)}>
                        Cancel
                      </button>
                      <button
                        type="button"
                        className="admin-btn admin-btn--sm admin-btn--primary"
                        disabled={busy === r.id || !note.trim()}
                        onClick={() => run(r.id, () => decideEquipmentRequest(r.id, "declined", note))}
                      >
                        Decline
                      </button>
                    </div>
                  ) : (
                    <div className="u-row u-shrink-0">
                      <button
                        type="button"
                        className="admin-btn admin-btn--sm"
                        disabled={busy === r.id}
                        onClick={() => {
                          setDeclining(r.id);
                          setNote("");
                        }}
                      >
                        Decline
                      </button>
                      <button
                        type="button"
                        className="admin-btn admin-btn--sm admin-btn--primary"
                        disabled={busy === r.id}
                        onClick={() => run(r.id, () => decideEquipmentRequest(r.id, "approved"))}
                      >
                        Approve
                      </button>
                    </div>
                  )
                ) : (
                  <span className="admin-cell-muted u-sm">Waiting for the equipment approver</span>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
      {purchases.length > 0 && (
        <>
          <div className="admin-shelf-heading u-mb-3">
            Purchases in progress
            <Badge>{purchases.length}</Badge>
          </div>
          <ul className="u-stack u-gap-3 u-m-0 u-p-0 u-list-plain">
            {purchases.map((p) => {
              const stage = purchaseStage(p);
              return (
                <li key={p.id} className="u-row u-wrap u-between u-gap-3 admin-quote">
                  <div className="u-min-0">
                    <div className="admin-cell-strong">
                      {personName(p.person, "Unknown")} · {humanize(p.type)}
                    </div>
                    <div className="admin-cell-muted u-sm">
                      {p.decided_at && `Approved ${formatDate(p.decided_at)}`}
                      {p.ordered_at && ` · ordered ${formatDate(p.ordered_at)}`}
                    </div>
                  </div>
                  <div className="u-row u-wrap u-gap-2">
                    <Badge tone={stage === "approved" ? "warn" : "neutral"}>{STAGE_LABEL[stage]}</Badge>
                    {invoiceMissing(p) && <Badge tone="warn">Red invoice missing</Badge>}
                    {stage === "ordered" && canDeliver && (
                      <>
                        <select
                          className="admin-input"
                          aria-label="Delivered item"
                          value={picked[p.id] ?? ""}
                          onChange={(e) => setPicked({ ...picked, [p.id]: e.target.value })}
                        >
                          <option value="">Delivered item…</option>
                          {items.map((i) => (
                            <option key={i.id} value={i.id}>
                              {i.label}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          className="admin-btn admin-btn--sm admin-btn--primary"
                          disabled={busy === p.id || !picked[p.id]}
                          onClick={() => run(p.id, () => fulfilEquipmentRequest(p.id, picked[p.id]))}
                        >
                          Mark delivered
                        </button>
                      </>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
          {items.length === 0 && purchases.some((p) => purchaseStage(p) === "ordered") && (
            <div className="admin-cell-muted u-sm u-mt-3">Add the delivered item with New equipment first, then pick it here.</div>
          )}
        </>
      )}
    </div>
  );
}
