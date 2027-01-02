"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { MayProp } from "@/kernel/identity/may-prop";
import { ConfirmButton } from "@/kernel/ui/ConfirmButton";
import { formatDate } from "@/kernel/ui/format";
import { showToast } from "@/kernel/ui/Toast";
import { domainsLabel, typeLabel, usedLabel } from "@/entities/company-os/lib/join-link-plan";
import { revokeJoinLinkAction } from "@/entities/company-os/lib/join-link-actions";
import type { JoinLinkRowView } from "@/entities/company-os/lib/join-links";
import { JoinLinkDrawer } from "./JoinLinkDrawer";

// The Join links card on Settings → Access → Invitations (I2.299.3). Anyone
// holding access.explain sees the live links; New join link and Revoke render
// only for access.manage, and the actions ask again. On an instance with no
// email sender the button gives way to the reason, since a joiner finishes
// through an email; an access.explain holder reads the same reason in the same
// place, so both know why no link is being made here.
export function JoinLinksCard({
  links,
  may,
  defaultDomain,
  unavailable,
}: {
  links: JoinLinkRowView[];
  may: MayProp;
  defaultDomain: string;
  /** Why no link can be made here, or null when one can. */
  unavailable: string | null;
}) {
  const manages = may["access.manage"] === true;
  const router = useRouter();
  const [open, setOpen] = useState(false);

  return (
    <div className="admin-card admin-section-card">
      <div className="admin-card-head">
        <div className="admin-card-title">Join links</div>
        {manages && !unavailable && (
          <button type="button" className="admin-btn" onClick={() => setOpen(true)}>
            New join link
          </button>
        )}
      </div>
      <p className="u-muted u-mb-3">
        Share one link instead of inviting each person. Whoever opens it with an email at an allowed domain joins holding the baseline of the
        link&apos;s employment type and no roles, and waits above for you to confirm. A link&apos;s address is shown once, when you make it.
      </p>
      {unavailable && <div className="admin-alert admin-alert--info">{unavailable}</div>}
      {links.length === 0 ? (
        <p className="u-muted u-m-0">No join links are live.</p>
      ) : (
        <div className="admin-table-wrap">
          <table className="admin-table admin-table--phone">
            <thead>
              <tr>
                <th>Label</th>
                <th>Joins as</th>
                <th>Who can join</th>
                <th>Joined</th>
                <th>Expires</th>
                <th>Made by</th>
                {manages && <th />}
              </tr>
            </thead>
            <tbody>
              {links.map((l) => (
                <tr key={l.id}>
                  <td className="admin-cell-phone-title">
                    <strong>{l.label}</strong>
                  </td>
                  <td data-label="Joins as">{typeLabel(l.employmentType)}</td>
                  <td data-label="Who can join">{domainsLabel(l.allowedDomains)}</td>
                  <td data-label="Joined" className="u-nowrap">
                    {usedLabel(l.useCount, l.cap)}
                  </td>
                  <td data-label="Expires" className="u-nowrap">
                    {formatDate(l.expiresAt)}
                  </td>
                  <td data-label="Made by">{l.madeBy}</td>
                  {manages && (
                    <td className="u-right u-nowrap">
                      <ConfirmButton
                        label="Revoke"
                        className="admin-btn admin-btn--sm admin-btn--danger"
                        title={`Revoke ${l.label}?`}
                        body={
                          <p>
                            Its address stops working at once, for anyone who has not finished joining. Whoever already joined through it stays
                            under Joined by link. A revoked link cannot be turned back on: make a new one instead.
                          </p>
                        }
                        confirmLabel="Revoke link"
                        onConfirm={async () => {
                          const res = await revokeJoinLinkAction(l.id);
                          if (res.ok) showToast({ message: res.message });
                          return res;
                        }}
                        onDone={() => router.refresh()}
                      />
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {open && <JoinLinkDrawer may={may} defaultDomain={defaultDomain} onClose={() => setOpen(false)} />}
    </div>
  );
}
