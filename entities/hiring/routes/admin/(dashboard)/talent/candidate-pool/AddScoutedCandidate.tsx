"use client";

import { useId, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { DetailDrawer } from "@/kernel/ui/DetailDrawer";
import type { MayProp } from "@/kernel/identity/may-prop";
import { addScoutedCandidate } from "./actions";
import { ABOUT_MAX } from "./limits";

// "+ Add candidate" on the candidate pool (T1.105; prototype approved
// 10 Dec 2026): a person the talent team scouted, entered by hand. Only a
// name and an email are needed; everything else, the CV and About included,
// is optional.

type Family = { key: string; label: string };

function Optional() {
  return <span className="ats-optional"> optional</span>;
}

/** `may` answers hiring.ats for the viewer (ADR 0014); without it the button is not rendered. */
export function AddScoutedCandidate({ families, may }: { families: Family[]; may: MayProp }) {
  const router = useRouter();
  const button = useRef<HTMLButtonElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const id = useId();
  const f = (name: string) => `${id}-${name}`;

  function close() {
    setOpen(false);
    setError(null);
    formRef.current?.reset();
  }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    const res = await addScoutedCandidate(new FormData(e.currentTarget));
    setBusy(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    router.refresh();
    close();
  }

  if (may["hiring.ats"] !== true) return null;
  return (
    <>
      <button ref={button} type="button" className="admin-btn admin-btn--primary" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        + Add candidate
      </button>
      <DetailDrawer
        open={open}
        onClose={close}
        className="ats-add-drawer"
        eyebrow="Candidate pool"
        title="Add a candidate"
        restoreFocus={() => {
          button.current?.focus();
          return !!button.current;
        }}
      >
        <form ref={formRef} className="admin-shelf-sections" onSubmit={submit} noValidate>
          <div className="admin-field">
            <label className="admin-label" htmlFor={f("name")}>Full name</label>
            <input className="admin-input" id={f("name")} name="fullName" type="text" autoComplete="off" required maxLength={200} />
          </div>
          <div className="admin-field">
            <label className="admin-label" htmlFor={f("email")}>Email</label>
            <input className="admin-input" id={f("email")} name="email" type="email" autoComplete="off" required aria-describedby={f("email-note")} />
            <div className="admin-hint" id={f("email-note")}>Used to spot someone who is already in the pool.</div>
          </div>
          <div className="ats-add-pair">
            <div className="admin-field">
              <label className="admin-label" htmlFor={f("phone")}>Phone<Optional /></label>
              <input className="admin-input" id={f("phone")} name="phone" type="tel" maxLength={50} />
            </div>
            <div className="admin-field">
              <label className="admin-label" htmlFor={f("li")}>LinkedIn<Optional /></label>
              <input className="admin-input" id={f("li")} name="linkedinUrl" type="url" maxLength={500} />
            </div>
          </div>
          <div className="admin-field">
            <label className="admin-label" htmlFor={f("title")}>Current title<Optional /></label>
            <input className="admin-input" id={f("title")} name="currentTitle" type="text" maxLength={200} />
          </div>
          <div className="admin-field">
            <label className="admin-label" htmlFor={f("family")}>Role family<Optional /></label>
            <select className="admin-select" id={f("family")} name="roleFamily" defaultValue="" aria-describedby={f("family-note")}>
              <option value="">Not sure yet</option>
              {families.map((fam) => (
                <option key={fam.key} value={fam.key}>
                  {fam.label}
                </option>
              ))}
            </select>
            <div className="admin-hint" id={f("family-note")}>Lists them under that tab too. Every candidate shows under All.</div>
          </div>
          <div className="admin-field">
            <label className="admin-label" htmlFor={f("cv")}>CV<Optional /></label>
            <input className="admin-input" id={f("cv")} name="resume" type="file" accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document" aria-describedby={f("cv-note")} />
            <div className="admin-hint" id={f("cv-note")}>PDF or .docx, max 10 MB. With a CV and a role family, the AI screen runs after saving.</div>
          </div>
          <div className="admin-field">
            <label className="admin-label" htmlFor={f("about")}>About<Optional /></label>
            <textarea className="admin-textarea" id={f("about")} name="about" rows={4} maxLength={ABOUT_MAX} aria-describedby={f("about-note")} />
            <div className="admin-hint" id={f("about-note")}>Where you found them and what stood out. Shown on their profile.</div>
          </div>
          {error && (
            <div className="admin-alert admin-alert--err" role="alert">
              {error}
            </div>
          )}
          <div className="admin-form-actions">
            <button type="submit" className="admin-btn admin-btn--primary" disabled={busy}>
              {busy ? "Adding…" : "Add candidate"}
            </button>
            <button type="button" className="admin-btn" onClick={close} disabled={busy}>
              Cancel
            </button>
          </div>
        </form>
      </DetailDrawer>
    </>
  );
}
