"use client";

import { useState } from "react";
import type { OneOnOne } from "@/entities/coaching/lib/data/profile";
import type { StoredGoalDraft } from "@/entities/coaching/lib/goal-draft";
import type { EdgesOptions } from "@/entities/coaching/lib/types";
import { decideGoalDraft } from "@/entities/coaching/lib/goal-draft-actions";
import { formatDate } from "@/kernel/ui/format";
import { specificTarget } from "@/entities/coaching/lib/goal-measure";
import { LadderSelect } from "../LadderSelect";
import type { ActionResult } from "./shared";
import type { MayProp } from "@/kernel/identity/may-prop";

// The FAST goal the summariser drafted from this 1-1 (T2.134), under the
// Summaries on the coach's row: accept it, add it with edits, or dismiss it.
// Coach only, like the private summary above it. A 1-1 with no draft (the
// evidence did not point at one goal) shows nothing here at all.
export function GoalDraftBlock({
  m,
  edges,
  run,
  busy,
  may,
}: {
  m: OneOnOne;
  edges: EdgesOptions;
  run: (label: string, fn: () => Promise<ActionResult>, onOk?: () => void) => void;
  busy: boolean;
  may: MayProp;
}) {
  const draft = m.goalDraft;
  const state = m.goalDraftState;
  const [editing, setEditing] = useState(false);
  const [ladder, setLadder] = useState("");
  const [form, setForm] = useState(() => (draft ? formOf(draft) : null));
  // Every part of the block is a decision, so without the action's atom there
  // is nothing to show; decideGoalDraft's own guard is still the rule.
  if (!draft || !state || !form || !may["surface.team"]) return null;

  // A new goal needs the company goal it ladders up to; an update keeps the
  // goal's own ladder, so the picker only shows for a new one.
  const isNew = draft.kind === "new";
  const needsLadder = isNew && !ladder;
  // "target 1 days to send, down from 3": the S line's own wording, so the
  // draft reads its measure the way every other goal surface does.
  const measure = specificTarget({ start: draft.start_value, target: draft.target_value, unit: draft.metric_unit });
  const set = (k: keyof DraftForm, v: string) => setForm((f) => (f ? { ...f, [k]: v } : f));

  return (
    <div className="admin-coach-block">
      <div className="admin-coach-block-head">
        <span className="admin-eyebrow">Drafted FAST goal</span>
        {state === "proposed" && !editing && (
          <div className="admin-coach-block-actions">
            <button
              className="admin-btn admin-btn--sm"
              disabled={busy}
              onClick={() => run("Dismiss draft", () => decideGoalDraft({ meetingId: m.id, decision: "dismiss" }))}
            >
              Dismiss
            </button>
            <button className="admin-btn admin-btn--sm" disabled={busy} onClick={() => setEditing(true)}>
              Edit
            </button>
            <button
              className="admin-btn admin-btn--sm admin-btn--growth"
              disabled={busy || needsLadder}
              title={needsLadder ? "Pick the company goal it ladders up to first." : undefined}
              onClick={() => run("Accept draft", () => decideGoalDraft({ meetingId: m.id, decision: "accept", ladder }))}
            >
              Accept
            </button>
          </div>
        )}
      </div>
      <div className="admin-coach-tier-label">
        {state === "accepted" || state === "edited"
          ? "On their Goals tab now."
          : "Private: only you. They see it once you accept it."}
      </div>

      {state === "proposed" && !editing && (
        <div className="admin-coach-block--prep admin-coach-draft">
          <div className="admin-coach-draft-line">
            {isNew ? (
              <span className="admin-badge admin-badge--info">New goal</span>
            ) : (
              <span className="admin-badge admin-badge--warn">Updates a current goal</span>
            )}
          </div>
          <div className="admin-coach-draft-title">{draft.title}</div>
          {draft.description_markdown && <div>{draft.description_markdown}</div>}
          <div className="admin-coach-draft-meta">
            {measure && (
              <span>
                <span className="admin-cell-muted">Measure </span>
                {measure}
              </span>
            )}
            {draft.due_date && (
              <span>
                <span className="admin-cell-muted">Due </span>
                {formatDate(draft.due_date)}
              </span>
            )}
          </div>
          {isNew && (
            <label className="admin-field">
              <span className="admin-label">Ladders up to</span>
              <LadderSelect edges={edges} value={ladder} onChange={setLadder} emptyLabel="Pick a company goal" required />
            </label>
          )}
          <div className="admin-coach-draft-rule" />
          <div className="admin-coach-tier-label">Why this goal</div>
          <div className="admin-coach-draft-quotes">
            {draft.evidence.map((e, i) => (
              <div key={i} className="admin-coach-draft-quote">
                <div>“{e.quote}”</div>
                <div className="admin-cell-muted">
                  {e.source === "minutes" ? "From the Minutes of this 1-1" : "From a client status report"}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {state === "proposed" && editing && (
        <div className="admin-coach-block--prep">
          <div className="admin-form-row">
            <label className="admin-field u-w-full">
              <span className="admin-label">Goal</span>
              <input className="admin-input" value={form.title} onChange={(e) => set("title", e.target.value)} />
            </label>
            <label className="admin-field u-w-full">
              <span className="admin-label">What it means</span>
              <textarea
                className="admin-input"
                rows={3}
                value={form.description}
                onChange={(e) => set("description", e.target.value)}
              />
            </label>
            <label className="admin-field">
              <span className="admin-label">Measured in</span>
              <input className="admin-input" value={form.unit} onChange={(e) => set("unit", e.target.value)} />
            </label>
            <label className="admin-field">
              <span className="admin-label">Start</span>
              <input className="admin-input" type="number" step="any" value={form.start} onChange={(e) => set("start", e.target.value)} />
            </label>
            <label className="admin-field">
              <span className="admin-label">Target</span>
              <input className="admin-input" type="number" step="any" value={form.target} onChange={(e) => set("target", e.target.value)} />
            </label>
            <label className="admin-field">
              <span className="admin-label">Due</span>
              <input className="admin-input" type="date" value={form.due} onChange={(e) => set("due", e.target.value)} />
            </label>
            {isNew && (
              <label className="admin-field u-w-full">
                <span className="admin-label">Ladders up to</span>
                <LadderSelect edges={edges} value={ladder} onChange={setLadder} emptyLabel="Pick a company goal" required />
              </label>
            )}
          </div>
          <div className="admin-form-actions">
            <button
              className="admin-btn admin-btn--sm admin-btn--growth"
              disabled={busy || needsLadder || !form.title.trim()}
              onClick={() =>
                run(
                  "Add goal",
                  () => decideGoalDraft({ meetingId: m.id, decision: "edit", ladder, fields: fieldsOf(form) }),
                  () => setEditing(false),
                )
              }
            >
              {isNew ? "Add as their goal" : "Update their goal"}
            </button>
            <button
              className="admin-btn admin-btn--sm"
              disabled={busy}
              onClick={() => {
                setForm(formOf(draft));
                setEditing(false);
              }}
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {(state === "accepted" || state === "edited") && (
        <div className="admin-coach-draft-line">
          <span className="admin-badge admin-badge--ok">
            {state === "edited" ? "Added with your edits" : "Added to their FAST goals"}
          </span>
          {state === "accepted" && <span className="admin-coach-draft-title">{draft.title}</span>}
          <a href="?tab=goals">Open Goals</a>
        </div>
      )}

      {state === "dismissed" && (
        <div className="admin-coach-draft-line">
          <span className="admin-cell-muted">You dismissed this draft. Nothing was added.</span>
          <button
            className="admin-btn admin-btn--sm"
            disabled={busy}
            onClick={() => run("Undo dismiss", () => decideGoalDraft({ meetingId: m.id, decision: "undo" }))}
          >
            Undo
          </button>
        </div>
      )}
    </div>
  );
}

type DraftForm = { title: string; description: string; unit: string; start: string; target: string; due: string };

function formOf(d: StoredGoalDraft): DraftForm {
  const s = (v: string | number | null) => (v == null ? "" : String(v));
  return {
    title: d.title,
    description: s(d.description_markdown),
    unit: s(d.metric_unit),
    start: s(d.start_value),
    target: s(d.target_value),
    due: s(d.due_date),
  };
}

function fieldsOf(f: DraftForm) {
  const text = (v: string) => (v.trim() ? v.trim() : null);
  const num = (v: string) => (v.trim() && Number.isFinite(Number(v)) ? Number(v) : null);
  return {
    title: f.title.trim(),
    descriptionMarkdown: text(f.description),
    metricUnit: text(f.unit),
    startValue: num(f.start),
    targetValue: num(f.target),
    dueDate: text(f.due),
  };
}
