"use client";

import { useId, useState, type ReactNode } from "react";
import Link from "next/link";
import { AtsPerson } from "@/kernel/ui/talent";
import { SaveNote, stopEsc } from "@/kernel/ui/inline-edit-core";
import type { Result } from "@/kernel/data/result";

export type SaveTerminationNote = (teamMemberId: string, note: string | null) => Promise<Result>;

/**
 * One person in "Who we lost": their comment on why they left under the meta
 * line, and an editor for it that opens across the whole row. The comment is
 * team_members.termination_note, the same one the team record shows; the
 * page passes the save in, so this file reaches no route.
 */
export function LostRow({
  teamMemberId,
  name,
  meta,
  note: initialNote,
  status,
  onSave,
}: {
  teamMemberId: string;
  name: string;
  meta: string;
  note: string | null;
  status: ReactNode;
  onSave: SaveTerminationNote;
}) {
  const [note, setNote] = useState(initialNote);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(initialNote ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fieldId = useId();

  function open() {
    setDraft(note ?? "");
    setError(null);
    setEditing(true);
  }

  async function save() {
    setSaving(true);
    setError(null);
    const r = await onSave(teamMemberId, draft);
    setSaving(false);
    if (!r.ok) {
      setError(r.error);
      return;
    }
    setNote(draft.trim() || null);
    setEditing(false);
  }

  return (
    <li className="ats-row">
      <span className="ats-row-main">
        <AtsPerson
          name={name}
          meta={meta}
          below={
            <>
              {note && <span className="ats-leave-note">{note}</span>}
              {!editing && (
                <button type="button" className="admin-link-btn ats-leave-add" onClick={open}>
                  {note ? "Edit comment" : "Add a comment"}
                </button>
              )}
            </>
          }
        />
      </span>
      <span className="ats-cand-status">{status}</span>
      <Link href={`/admin/talent/team/${teamMemberId}`} className="admin-btn admin-btn--sm">
        Open record
      </Link>
      {editing && (
        <div className="ats-leave-edit">
          <label className="admin-label" htmlFor={fieldId}>
            Comment on why {name} left
          </label>
          <textarea
            id={fieldId}
            className="admin-textarea"
            rows={3}
            autoFocus
            value={draft}
            placeholder="What happened, in a sentence or two. Also shown on their team record."
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              stopEsc(e);
              if (e.key === "Escape") setEditing(false);
            }}
          />
          <div className="admin-form-actions">
            <button type="button" className="admin-btn admin-btn--primary admin-btn--sm" disabled={saving} onClick={save}>
              Save comment
            </button>
            <button type="button" className="admin-btn admin-btn--sm" disabled={saving} onClick={() => setEditing(false)}>
              Cancel
            </button>
            <SaveNote saving={saving} error={error} />
          </div>
        </div>
      )}
    </li>
  );
}
