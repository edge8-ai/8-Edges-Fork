"use client";

import { useState } from "react";
import { SurfaceLink as Link } from "@/kernel/shell/SurfaceLink";
import { Badge } from "@/kernel/ui/Badge";
import { ExternalLink } from "@/kernel/ui/ExternalLink";
import { formatDate } from "@/kernel/ui/format";
import { useActionRunner } from "@/kernel/ui/useActionRunner";
import type { MayProp } from "@/kernel/identity/may-prop";
import type { CoachRow } from "@/entities/crm/lib/coaches";
import { COACH_SOURCES, COACH_SOURCE_LABEL, COACH_TERMS, COACH_TERMS_LABEL } from "@/entities/crm/lib/coaches-shapes";
import { moveCoach, updateCoach } from "@/entities/crm/lib/coaches-actions";

// One coaching practice, in the drawer a card opens: what we know about it,
// the partnership, the next step, and every deal it referred. The facts read
// as plain text until Edit is pressed.

const ATOM = "crm.pipeline";
const REFERRAL_TONE = { won: "ok", lost: "neutral", open: "info" } as const;

function Fact({ label, value }: { label: string; value: string | number | null | undefined }) {
  return (
    <>
      <dt>{label}</dt>
      <dd>{value === null || value === undefined || value === "" ? "Not known yet" : value}</dd>
    </>
  );
}

export function CoachDetail({ coach, may }: { coach: CoachRow; may: MayProp }) {
  const canWork = may[ATOM] === true;
  const { note, pending, run } = useActionRunner();
  const [editing, setEditing] = useState(false);
  const [f, setF] = useState({
    source: coach.source ?? "",
    framework: coach.framework ?? "",
    network: coach.network ?? "",
    areaServed: coach.areaServed ?? "",
    coachCount: coach.coachCount == null ? "" : String(coach.coachCount),
    activeClients: coach.activeClients == null ? "" : String(coach.activeClients),
    clientProfile: coach.clientProfile ?? "",
    engagementModel: coach.engagementModel ?? "",
    tools: coach.tools ?? "",
    aiStance: coach.aiStance ?? "",
    audience: coach.audience ?? "",
    terms: coach.terms ?? "",
    systemBuilt: coach.systemBuilt,
    aiOfficerCertified: coach.aiOfficerCertified,
    nextStep: coach.nextStep ?? "",
    nextStepDate: coach.nextStepDate ?? "",
    notes: coach.notes ?? "",
  });
  const set = <K extends keyof typeof f>(key: K, value: (typeof f)[K]) => setF((prev) => ({ ...prev, [key]: value }));

  function save() {
    run(() => updateCoach({ id: coach.id, ...f, source: f.source as (typeof COACH_SOURCES)[number] | "", terms: f.terms as (typeof COACH_TERMS)[number] | "" }), "Saved.", () => setEditing(false));
  }

  const text = (key: "framework" | "network" | "areaServed" | "clientProfile" | "engagementModel" | "tools" | "aiStance" | "audience" | "nextStep", label: string) => (
    <div className="admin-field">
      <label htmlFor={`coach-${key}`}>{label}</label>
      <input id={`coach-${key}`} className="admin-input" value={f[key]} onChange={(e) => set(key, e.target.value)} />
    </div>
  );

  return (
    <div className="u-stack u-gap-3">
      <div className="u-row u-gap-2 u-wrap">
        {coach.company.website && <ExternalLink href={`https://${coach.company.website.replace(/^https?:\/\//i, "")}`}>{coach.company.website.replace(/^https?:\/\//i, "")}</ExternalLink>}
        <Link href={`/admin/revenue/companies/${coach.company.id}`} className="admin-auth-link">
          Company record, coaches and activity →
        </Link>
      </div>

      {note && <div className={`admin-alert admin-alert--${note.tone === "ok" ? "ok" : "err"}`}>{note.text}</div>}

      {!editing ? (
        <>
          <section className="admin-section-card">
            <div className="admin-card-head">
              <h3 className="admin-card-title">The practice</h3>
              {canWork && (
                <button type="button" className="admin-btn admin-btn--sm" onClick={() => setEditing(true)}>
                  Edit
                </button>
              )}
            </div>
            <dl className="admin-kv">
              <Fact label="Lead coach" value={coach.leadCoach?.name} />
              <Fact label="Framework" value={coach.framework} />
              <Fact label="Network" value={coach.network} />
              <Fact label="Area served" value={coach.areaServed} />
              <Fact label="Coaches" value={coach.coachCount == null ? null : coach.coachCount === 1 ? "1 (solo)" : `${coach.coachCount} (team)`} />
              <Fact label="Active clients" value={coach.activeClients} />
              <Fact label="Client type" value={coach.clientProfile} />
              <Fact label="How they sell" value={coach.engagementModel} />
              <Fact label="Tools" value={coach.tools} />
              <Fact label="AI stance" value={coach.aiStance} />
              <Fact label="Audience" value={coach.audience} />
            </dl>
          </section>

          <section className="admin-section-card">
            <h3 className="admin-card-title">Partnership</h3>
            <dl className="admin-kv">
              <Fact label="Terms" value={coach.terms ? COACH_TERMS_LABEL[coach.terms] : null} />
              <Fact label="System built" value={coach.systemBuilt ? "Yes" : "No"} />
              <Fact label="AI Officer" value={coach.aiOfficerCertified ? "Yes" : "No"} />
              <Fact label="Source" value={coach.source ? COACH_SOURCE_LABEL[coach.source] : null} />
              <Fact label="Next step" value={coach.nextStep ? `${coach.nextStep}${coach.nextStepDate ? ` · ${formatDate(coach.nextStepDate)}` : ""}` : null} />
              {coach.lostReason && <Fact label="Lost because" value={coach.lostReason} />}
              {coach.notes && <Fact label="Notes" value={coach.notes} />}
            </dl>
          </section>
        </>
      ) : (
        <section className="admin-section-card u-stack u-gap-3">
          <h3 className="admin-card-title">Edit the practice</h3>
          <div className="u-grid-2 u-gap-3">
            {text("framework", "Framework")}
            {text("network", "Network")}
            {text("areaServed", "Area served")}
            <div className="admin-field">
              <label htmlFor="coach-count">Coaches in the practice</label>
              <input id="coach-count" className="admin-input" type="number" min={1} value={f.coachCount} onChange={(e) => set("coachCount", e.target.value)} />
            </div>
            <div className="admin-field">
              <label htmlFor="coach-clients">Active clients</label>
              <input id="coach-clients" className="admin-input" type="number" min={0} value={f.activeClients} onChange={(e) => set("activeClients", e.target.value)} />
            </div>
            {text("clientProfile", "Client type")}
            {text("engagementModel", "How they sell")}
            {text("tools", "Tools")}
            {text("aiStance", "AI stance")}
            {text("audience", "Audience")}
            <div className="admin-field">
              <label htmlFor="coach-terms">Terms</label>
              <select id="coach-terms" className="admin-input" value={f.terms} onChange={(e) => set("terms", e.target.value)}>
                <option value="">Not agreed yet</option>
                {COACH_TERMS.map((t) => (
                  <option key={t} value={t}>
                    {COACH_TERMS_LABEL[t]}
                  </option>
                ))}
              </select>
            </div>
            <div className="admin-field">
              <label htmlFor="coach-source">Source</label>
              <select id="coach-source" className="admin-input" value={f.source} onChange={(e) => set("source", e.target.value)}>
                <option value="">Not recorded</option>
                {COACH_SOURCES.map((s) => (
                  <option key={s} value={s}>
                    {COACH_SOURCE_LABEL[s]}
                  </option>
                ))}
              </select>
            </div>
            {text("nextStep", "Next step")}
            <div className="admin-field">
              <label htmlFor="coach-next-date">Next step due</label>
              <input id="coach-next-date" className="admin-input" type="date" value={f.nextStepDate} onChange={(e) => set("nextStepDate", e.target.value)} />
            </div>
          </div>
          <label className="u-row u-gap-2">
            <input type="checkbox" checked={f.systemBuilt} onChange={(e) => set("systemBuilt", e.target.checked)} /> System built for the practice
          </label>
          <label className="u-row u-gap-2">
            <input type="checkbox" checked={f.aiOfficerCertified} onChange={(e) => set("aiOfficerCertified", e.target.checked)} /> Lead coach is a certified AI Officer
          </label>
          <div className="admin-field">
            <label htmlFor="coach-notes">Notes</label>
            <textarea id="coach-notes" className="admin-input" rows={3} value={f.notes} onChange={(e) => set("notes", e.target.value)} />
          </div>
          <span className="u-row u-gap-2">
            <button type="button" className="admin-btn admin-btn--primary" onClick={save} disabled={pending}>
              {pending ? "Saving…" : "Save"}
            </button>
            <button type="button" className="admin-btn" onClick={() => setEditing(false)} disabled={pending}>
              Cancel
            </button>
          </span>
        </section>
      )}

      <section className="admin-section-card">
        <h3 className="admin-card-title">
          Referrals <span className="admin-home-note">{coach.referred === 0 ? "none yet" : `${coach.referred} referred, ${coach.won} won`}</span>
        </h3>
        {coach.referrals.length > 0 && (
          <div className="dash-list">
            {coach.referrals.map((d) => (
              <div key={d.id} className="dash-list-row">
                <div className="dash-list-main">
                  <div className="dash-list-title">{d.client ?? d.title}</div>
                  <div className="dash-list-sub">{[d.referredBy ? `Referred by ${d.referredBy}` : null, d.usd != null ? `US$${d.usd.toLocaleString("en-US")}` : null].filter(Boolean).join(" · ")}</div>
                </div>
                <div className="dash-list-aside">
                  <Badge tone={REFERRAL_TONE[d.status]}>{d.status === "open" ? "Open" : d.status === "won" ? "Won" : "Lost"}</Badge>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {canWork && coach.shownStage !== "lost" && coach.shownStage !== "lead" && <MarkLost id={coach.id} />}
    </div>
  );
}

function MarkLost({ id }: { id: string }) {
  const { note, pending, run } = useActionRunner();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  if (!open) {
    return (
      <button type="button" className="admin-link-btn" onClick={() => setOpen(true)}>
        Mark this coach lost
      </button>
    );
  }
  return (
    <div className="u-stack u-gap-2">
      <div className="admin-field">
        <label htmlFor="coach-detail-lost">Why is it lost?</label>
        <input id="coach-detail-lost" className="admin-input" value={reason} onChange={(e) => setReason(e.target.value)} />
      </div>
      <span className="u-row u-gap-2">
        <button type="button" className="admin-btn admin-btn--primary" disabled={pending || !reason.trim()} onClick={() => run(() => moveCoach({ id, stage: "lost", lostReason: reason }), "Marked lost.", () => setOpen(false))}>
          Mark lost
        </button>
        <button type="button" className="admin-btn" onClick={() => setOpen(false)} disabled={pending}>
          Cancel
        </button>
      </span>
      {note && <div className={`admin-alert admin-alert--${note.tone === "ok" ? "ok" : "err"}`}>{note.text}</div>}
    </div>
  );
}
