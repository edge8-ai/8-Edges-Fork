"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Badge } from "@/kernel/ui/Badge";
import { DetailDrawer } from "@/kernel/ui/DetailDrawer";
import type { MayProp } from "@/kernel/identity/may-prop";
import {
  JOIN_LINK_DAYS,
  JOIN_LINK_TYPES,
  joinLinkFormInput,
  joinLinkSteps,
  joinLinkSummary,
  joinsHolding,
  MAX_JOIN_LINK_LABEL,
  readJoinLinkForm,
  typeLabel,
  type JoinLinkForm,
  type JoinLinkTerms,
  type JoinLinkType,
} from "@/entities/company-os/lib/join-link-plan";
import { createJoinLinkAction } from "@/entities/company-os/lib/join-link-actions";
import { CopyButton } from "./CopyButton";

// New join link (I2.299.3). The fields are read with the schema the create
// action parses with (readJoinLinkForm), so what the box promises and what
// Create accepts cannot disagree. Once made, the drawer turns into the
// address, shown this once, with Copy.

export function JoinLinkDrawer(props: { may: MayProp; defaultDomain: string; onClose: () => void }) {
  // The card opens it only for access.manage; the drawer asks again, as the action will.
  if (props.may["access.manage"] !== true) return null;
  return <NewJoinLink defaultDomain={props.defaultDomain} onClose={props.onClose} />;
}

/** The drawer once a link is made: its address, shown this once, and what it allows. */
export function JoinLinkCreated({ link, address, onClose }: { link: JoinLinkTerms; address: string; onClose: () => void }) {
  return (
    <DetailDrawer open onClose={onClose} eyebrow="Access" title="New join link">
      <div>
        <Badge tone="ok">Link created</Badge>
      </div>
      <div className="admin-field u-mt-4">
        <span className="admin-label">Copy this link now</span>
        <div className="admin-form-row">
          <input className="admin-input u-grow" readOnly value={address} aria-label="Join link" onFocus={(e) => e.currentTarget.select()} />
          <CopyButton text={address} className="admin-btn admin-btn--primary" />
        </div>
        <span className="admin-hint">This is the only time the link is shown. If it is lost, revoke it and make a new one.</span>
      </div>
      <div className="admin-card admin-card--outlined u-p-3 u-mt-4">
        <div className="admin-label">{link.label}</div>
        <ul className="u-list-plain u-mt-1">
          {joinLinkSummary(link).map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ul>
      </div>
      <div className="admin-form-actions u-mt-4">
        <button type="button" className="admin-btn admin-btn--primary" onClick={onClose}>
          Done
        </button>
      </div>
    </DetailDrawer>
  );
}

function NewJoinLink({ defaultDomain, onClose }: { defaultDomain: string; onClose: () => void }) {
  const router = useRouter();
  const [form, setForm] = useState<JoinLinkForm>({ label: "", employmentType: "full_time", allowedDomains: defaultDomain, days: JOIN_LINK_DAYS[0], upTo: "" });
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<{ link: JoinLinkTerms; address: string } | null>(null);
  const [pending, startCreate] = useTransition();

  if (created) return <JoinLinkCreated link={created.link} address={created.address} onClose={onClose} />;

  const set = <K extends keyof JoinLinkForm>(key: K, value: JoinLinkForm[K]) => setForm((f) => ({ ...f, [key]: value }));
  const { preview, ready, refusal } = readJoinLinkForm(form, new Date());

  function create() {
    startCreate(async () => {
      const res = await createJoinLinkAction(joinLinkFormInput(form));
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setError(null);
      setCreated({ link: res.link, address: res.address });
      router.refresh();
    });
  }

  return (
    <DetailDrawer open onClose={onClose} eyebrow="Access" title="New join link">
      {error && <div className="admin-alert admin-alert--err">{error}</div>}
      <label className="admin-field">
        <span className="admin-label">Label</span>
        <input
          className="admin-input"
          value={form.label}
          autoFocus
          maxLength={MAX_JOIN_LINK_LABEL}
          onChange={(e) => set("label", e.target.value)}
          placeholder="January starters"
        />
        <span className="admin-hint">So you can tell links apart. Each joiner shows the link they came through.</span>
      </label>
      <label className="admin-field">
        <span className="admin-label">Joins as</span>
        <select className="admin-select" value={form.employmentType} onChange={(e) => set("employmentType", e.target.value as JoinLinkType)}>
          {JOIN_LINK_TYPES.map((t) => (
            <option key={t} value={t}>
              {typeLabel(t)}
            </option>
          ))}
        </select>
        <span className="admin-hint">They hold {joinsHolding(form.employmentType)} until you add some.</span>
      </label>
      <label className="admin-field">
        <span className="admin-label">Who can join</span>
        <input className="admin-input" value={form.allowedDomains} onChange={(e) => set("allowedDomains", e.target.value)} placeholder="example.com" />
        <span className="admin-hint">Required. Only emails at these domains can join. Separate several with commas.</span>
      </label>
      <div className="u-grid-2">
        <label className="admin-field">
          <span className="admin-label">Expires after</span>
          <select className="admin-select" value={form.days} onChange={(e) => set("days", Number(e.target.value))}>
            {JOIN_LINK_DAYS.map((d) => (
              <option key={d} value={d}>
                {d === 1 ? "1 day" : `${d} days`}
              </option>
            ))}
          </select>
        </label>
        <label className="admin-field">
          <span className="admin-label">Up to</span>
          <input className="admin-input" inputMode="numeric" value={form.upTo} onChange={(e) => set("upTo", e.target.value)} />
          <span className="admin-hint">People. Leave empty for no limit.</span>
        </label>
      </div>

      <div className="admin-card admin-card--outlined u-p-3">
        <div className="admin-label">What will happen when you create it</div>
        {preview && (
          <ol className="u-list-inset u-mt-1 u-mb-0">
            {joinLinkSteps(preview).map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ol>
        )}
        {refusal && <p className="u-err u-mt-2 u-mb-0">{refusal}</p>}
      </div>

      <div className="admin-form-actions u-mt-4">
        <button type="button" className="admin-btn admin-btn--primary" disabled={!ready || pending} onClick={create}>
          {pending ? "Creating…" : "Create link"}
        </button>
        <button type="button" className="admin-btn" onClick={onClose}>
          Cancel
        </button>
      </div>
    </DetailDrawer>
  );
}
