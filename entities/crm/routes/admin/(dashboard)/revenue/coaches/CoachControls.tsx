"use client";

import { useState } from "react";
import { useActionRunner } from "@/kernel/ui/useActionRunner";
import type { MayProp } from "@/kernel/identity/may-prop";
import { COACH_SOURCES, COACH_SOURCE_LABEL, type CoachSource } from "@/entities/crm/lib/coaches-shapes";
import { addCoach, moveCoach } from "@/entities/crm/lib/coaches-actions";

// The Coach Pipeline's two small controls: the form that puts a practice on
// the list or the board, and the lead list's "Move to Qualify". Both render
// only for someone who may write; the actions ask again.

const ATOM = "crm.pipeline";

export function AddCoachForm({ may }: { may: MayProp }) {
  const { note, setNote, pending, startTransition, router } = useActionRunner();
  const [open, setOpen] = useState(false);
  const [practiceName, setPracticeName] = useState("");
  const [website, setWebsite] = useState("");
  const [coachName, setCoachName] = useState("");
  const [coachEmail, setCoachEmail] = useState("");
  const [framework, setFramework] = useState("");
  const [areaServed, setAreaServed] = useState("");
  const [source, setSource] = useState<CoachSource | "">("");
  const [stage, setStage] = useState<"lead" | "qualify">("qualify");

  if (!may[ATOM]) return null;
  if (!open) {
    return (
      <div className="u-mb-4">
        <button type="button" className="admin-btn admin-btn--primary" onClick={() => setOpen(true)}>
          Add coach
        </button>
        {note && <div className={`admin-alert admin-alert--${note.tone === "ok" ? "ok" : "err"} u-mt-2`}>{note.text}</div>}
      </div>
    );
  }

  // The action says what it matched (an existing company or a new one), so a
  // match nobody expected is seen; useActionRunner's fixed message would hide it.
  function submit() {
    setNote(null);
    startTransition(async () => {
      const res = await addCoach({ practiceName, website, coachName, coachEmail, framework, areaServed, source, stage });
      if (!res.ok) {
        setNote({ tone: "err", text: res.error });
        return;
      }
      setNote({ tone: "ok", text: res.message });
      setPracticeName("");
      setWebsite("");
      setCoachName("");
      setCoachEmail("");
      setFramework("");
      setAreaServed("");
      setOpen(false);
      router.refresh();
    });
  }

  return (
    <div className="admin-section-card u-mb-5">
      <h2 className="admin-card-title">Add a coach</h2>
      <div className="admin-form-row u-row u-items-end u-gap-3 u-wrap">
        <div className="admin-field u-flex-1">
          <label htmlFor="coach-add-practice">Practice</label>
          <input id="coach-add-practice" className="admin-input" value={practiceName} onChange={(e) => setPracticeName(e.target.value)} />
        </div>
        <div className="admin-field u-flex-1">
          <label htmlFor="coach-add-website">Website</label>
          <input id="coach-add-website" className="admin-input" placeholder="example.com" value={website} onChange={(e) => setWebsite(e.target.value)} />
        </div>
        <div className="admin-field u-flex-1">
          <label htmlFor="coach-add-framework">Framework</label>
          <input id="coach-add-framework" className="admin-input" placeholder="EOS, Scaling Up, Metronomics" value={framework} onChange={(e) => setFramework(e.target.value)} />
        </div>
        <div className="admin-field u-flex-1">
          <label htmlFor="coach-add-area">Area served</label>
          <input id="coach-add-area" className="admin-input" value={areaServed} onChange={(e) => setAreaServed(e.target.value)} />
        </div>
      </div>
      <div className="admin-form-row u-row u-items-end u-gap-3 u-wrap u-mt-3">
        <div className="admin-field u-flex-1">
          <label htmlFor="coach-add-name">Lead coach (optional)</label>
          <input id="coach-add-name" className="admin-input" value={coachName} onChange={(e) => setCoachName(e.target.value)} />
        </div>
        <div className="admin-field u-flex-1">
          <label htmlFor="coach-add-email">Their email</label>
          <input id="coach-add-email" className="admin-input" type="email" value={coachEmail} onChange={(e) => setCoachEmail(e.target.value)} />
        </div>
        <div className="admin-field u-flex-1">
          <label htmlFor="coach-add-source">Source</label>
          <select id="coach-add-source" className="admin-input" value={source} onChange={(e) => setSource(e.target.value as CoachSource | "")}>
            <option value="">Not recorded</option>
            {COACH_SOURCES.map((s) => (
              <option key={s} value={s}>
                {COACH_SOURCE_LABEL[s]}
              </option>
            ))}
          </select>
        </div>
        <div className="admin-field u-flex-1">
          <label htmlFor="coach-add-stage">Starts at</label>
          <select id="coach-add-stage" className="admin-input" value={stage} onChange={(e) => setStage(e.target.value as "lead" | "qualify")}>
            <option value="qualify">Qualify (we have spoken)</option>
            <option value="lead">Lead list (not yet)</option>
          </select>
        </div>
      </div>
      <span className="u-row u-gap-2 u-mt-3">
        <button type="button" className="admin-btn admin-btn--primary" onClick={submit} disabled={pending}>
          {pending ? "Adding…" : "Add coach"}
        </button>
        <button type="button" className="admin-btn" onClick={() => setOpen(false)} disabled={pending}>
          Cancel
        </button>
      </span>
      {note && <div className={`admin-alert admin-alert--${note.tone === "ok" ? "ok" : "err"} u-mt-2`}>{note.text}</div>}
    </div>
  );
}

export function MoveToQualify({ id, may }: { id: string; may: MayProp }) {
  const { note, pending, run } = useActionRunner();
  if (!may[ATOM]) return null;
  return (
    <>
      <button type="button" className="admin-link-btn" disabled={pending} onClick={() => run(() => moveCoach({ id, stage: "qualify" }), "Moved.")}>
        Move to Qualify
      </button>
      {note?.tone === "err" && <div className="admin-alert admin-alert--err u-mt-2">{note.text}</div>}
    </>
  );
}
