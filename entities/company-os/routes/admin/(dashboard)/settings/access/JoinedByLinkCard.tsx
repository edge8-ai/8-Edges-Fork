"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Badge } from "@/kernel/ui/Badge";
import type { MayProp } from "@/kernel/identity/may-prop";
import { formatDate } from "@/kernel/ui/format";
import { showToast } from "@/kernel/ui/Toast";
import type { BundleOption } from "@/entities/company-os/lib/access-invite-plan";
import { typeLabel } from "@/entities/company-os/lib/join-link-plan";
import { confirmJoinerAction } from "@/entities/company-os/lib/join-settle-actions";
import type { JoinerRowView } from "@/entities/company-os/lib/join-settle";
import { JoinerDialog, type JoinerDialogKind } from "./JoinerDialog";

// The Joined by link card on Settings → Access → Invitations (I2.299.5),
// between the invitations and the Join links card. It lists everyone who
// joined through a link and is neither confirmed nor removed. Anyone holding
// access.explain reads the list; Confirm and Remove render only for
// access.manage, and the actions ask again. Confirm with no roles is one click
// (spec story 34): the row's Confirm runs at once, and Confirm with roles opens
// the dialog with the invite drawer's role cards (story 35).
export function JoinedByLinkCard({ joiners, may, bundles }: { joiners: JoinerRowView[]; may: MayProp; bundles: BundleOption[] }) {
  const manages = may["access.manage"] === true;
  const router = useRouter();
  const [open, setOpen] = useState<{ kind: JoinerDialogKind; joiner: JoinerRowView } | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  function done(message: string) {
    setOpen(null);
    showToast({ message });
    router.refresh();
  }

  async function confirmNow(joiner: JoinerRowView) {
    setConfirming(joiner.id);
    setError(null);
    const res = await confirmJoinerAction({ joinerId: joiner.id });
    setConfirming(null);
    if (res.ok) done(res.message);
    else setError(res.error);
  }

  return (
    <div className="admin-card admin-section-card">
      <div className="admin-card-head">
        <div className="admin-card-title">
          Joined by link {joiners.length > 0 && <Badge tone="info">{joiners.length} to confirm</Badge>}
        </div>
      </div>
      {/* The prototype's words are a manager's; someone who only reads the list is told who settles it instead. */}
      <p className="u-muted u-mb-3">
        {manages
          ? "They joined through a join link and can open the Team pages, but they do not count as current staff until you confirm them. Confirm keeps them, and you can add roles as you do. Remove takes their login back."
          : "They joined through a join link and can open the Team pages. They do not count as current staff until someone who manages access confirms them, or removes them."}
      </p>
      {error && <div className="admin-alert admin-alert--err u-mb-3">{error}</div>}
      {joiners.length === 0 ? (
        <p className="u-muted u-m-0">Nobody is waiting.</p>
      ) : (
        <div className="admin-table-wrap">
          <table className="admin-table admin-table--phone">
            <thead>
              <tr>
                <th>Person</th>
                <th>Joined through</th>
                <th>Joins as</th>
                <th>Joined</th>
                {manages && <th />}
              </tr>
            </thead>
            <tbody>
              {joiners.map((j) => (
                <tr key={j.id}>
                  <td className="admin-cell-phone-title">
                    <strong>{j.name}</strong>
                    <div className="admin-hint">{j.email}</div>
                  </td>
                  <td data-label="Joined through">{j.linkLabel}</td>
                  <td data-label="Joins as">{j.employmentType ? typeLabel(j.employmentType) : "Unknown"}</td>
                  <td data-label="Joined" className="u-nowrap">
                    {formatDate(j.joinedAt)}
                  </td>
                  {manages && (
                    <td className="u-right u-nowrap admin-cell-phone-actions">
                      <button
                        type="button"
                        className="admin-btn admin-btn--sm admin-btn--primary u-mr-2"
                        disabled={confirming !== null}
                        onClick={() => void confirmNow(j)}
                      >
                        {confirming === j.id ? "Confirming…" : "Confirm"}
                      </button>
                      {bundles.length > 0 && (
                        <button
                          type="button"
                          className="admin-btn admin-btn--sm u-mr-2"
                          disabled={confirming !== null}
                          onClick={() => setOpen({ kind: "confirm", joiner: j })}
                        >
                          Confirm with roles
                        </button>
                      )}
                      <button
                        type="button"
                        className="admin-btn admin-btn--sm admin-btn--danger"
                        disabled={confirming !== null}
                        onClick={() => setOpen({ kind: "remove", joiner: j })}
                      >
                        Remove
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {open && (
        <JoinerDialog
          kind={open.kind}
          joiner={open.joiner}
          bundles={bundles}
          may={may}
          onClose={() => setOpen(null)}
          onDone={done}
        />
      )}
    </div>
  );
}
