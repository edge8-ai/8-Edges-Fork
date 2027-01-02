"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { granteeRefusal } from "@/kernel/identity/access-grants";
import type { MayProp } from "@/kernel/identity/may-prop";
import { baselineWords, type BundleOption } from "@/entities/company-os/lib/access-invite-plan";
import { reasonReady } from "@/entities/company-os/lib/access-reason";
import { typeLabel } from "@/entities/company-os/lib/join-link-plan";
import { confirmJoinerAction, removeJoinerAction } from "@/entities/company-os/lib/join-settle-actions";
import type { JoinerRowView } from "@/entities/company-os/lib/join-settle";
import { BundleChoices } from "./InviteChoices";

export type JoinerDialogKind = "confirm" | "remove";

/**
 * Confirm or Remove one joiner (I2.299.5), in a dialog over the Joined by link
 * card. Confirm offers the same role cards as the invite drawer, all optional;
 * a reason is asked only once a role is picked, because it is what the grant
 * rows record. Remove always asks why. Built on the admin-modal classes, as
 * CloseDealDialog is, because ConfirmDialog's confirm is always the danger
 * button and always enabled. Renders nothing without access.manage; the
 * actions ask again.
 */
export function JoinerDialog({
  kind,
  joiner,
  bundles,
  may,
  onClose,
  onDone,
}: {
  kind: JoinerDialogKind;
  joiner: JoinerRowView;
  bundles: BundleOption[];
  may: MayProp;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const [reason, setReason] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const firstRef = useRef<HTMLButtonElement & HTMLInputElement>(null);
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  });
  useEffect(() => {
    firstRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeRef.current();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  if (may["access.manage"] !== true) return null;
  if (typeof document === "undefined") return null;

  const confirming = kind === "confirm";
  const roles = [...chosen];
  // With the type unknown the dialog cannot tell; Confirm reads the team row and refuses there.
  const type = joiner.employmentType;
  const superAdminRefused = type !== null && chosen.has("super-admin") && granteeRefusal("super-admin", { employmentTypes: [type] }) !== null;
  const ready = !pending && !superAdminRefused && (confirming && roles.length === 0 ? true : reasonReady(reason));
  const title = confirming ? `Confirm ${joiner.name}?` : `Remove ${joiner.name}?`;

  async function run() {
    if (!ready) return;
    setPending(true);
    setError(null);
    const res = confirming
      ? await confirmJoinerAction({ joinerId: joiner.id, roleKeys: roles, reason })
      : await removeJoinerAction({ joinerId: joiner.id, reason });
    setPending(false);
    if (res.ok) onDone(res.message);
    else setError(res.error);
  }

  return createPortal(
    <div className="admin-modal-backdrop" onClick={() => !pending && onClose()}>
      <div className="admin-modal" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="admin-modal-title">{title}</div>
        <div className="admin-modal-body">
          {confirming ? (
            <p>
              {joiner.name} ({joiner.email}) stays on the team{type ? ` as ${typeLabel(type)}, holding ${baselineWords(type)},` : ""} and counts as current
              staff from now on. Pick any roles they need as well; you can grant more later from the People tab.
            </p>
          ) : (
            <p>
              {joiner.name}&apos;s login is deleted, any role they hold is revoked, and the team membership the join added is removed. Their People
              record stays. The link&apos;s count of joiners does not go down: removing someone frees no place on it.
            </p>
          )}
        </div>
        {confirming && bundles.length > 0 && (
          <div className="u-mt-3">
            <div className="admin-label u-mb-2">Roles to grant (optional)</div>
            <BundleChoices
              bundles={bundles}
              chosen={chosen}
              superAdminRefused={superAdminRefused}
              onToggle={(key) =>
                setChosen((prev) => {
                  const next = new Set(prev);
                  if (next.has(key)) next.delete(key);
                  else next.add(key);
                  return next;
                })
              }
            />
          </div>
        )}
        {(!confirming || roles.length > 0) && (
          <label className="admin-field u-mt-3">
            <span className="admin-label">{confirming ? "Why they get these roles" : "Why they are removed"}</span>
            <input
              ref={confirming ? undefined : firstRef}
              className="admin-input"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") void run();
              }}
            />
          </label>
        )}
        {error && <div className="admin-alert admin-alert--err u-mt-3">{error}</div>}
        <div className="admin-modal-actions">
          <button type="button" className="admin-btn" onClick={onClose} disabled={pending}>
            {confirming ? "Not yet" : "Keep them"}
          </button>
          <button
            ref={confirming ? firstRef : undefined}
            type="button"
            className={`admin-btn ${confirming ? "admin-btn--primary" : "admin-btn--danger"}`}
            disabled={!ready}
            onClick={() => void run()}
          >
            {pending ? "Working…" : confirming ? (roles.length > 0 ? `Confirm and grant ${roles.length}` : "Confirm") : "Remove"}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
