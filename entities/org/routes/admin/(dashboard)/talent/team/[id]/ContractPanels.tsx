"use client";

import { useState } from "react";
import { ConfirmButton } from "@/kernel/ui/ConfirmButton";
import { formatDate } from "@/kernel/ui/format";
import { datesReadNote, type ContractRow, type DatesRead } from "@/entities/org/lib/contracts-shared";
import type { SaveResult } from "../actions";

// The Contracts card's two panels (T1.107, T1.110): the check of an uploaded
// PDF's dates before it is saved, and the edit of a contract on file. Each
// takes the place of the upload row while it is open; the card holds the state.

/** An uploaded PDF waiting for its dates to be checked, and the contract it replaces, if any. */
export type Checking = { file: File; path: string; dates: DatesRead; replaces: ContractRow | null };

export function ContractCheck({
  checking,
  saving,
  error,
  onSave,
  onCancel,
}: {
  checking: Checking;
  saving: boolean;
  error: string | null;
  onSave: (form: HTMLFormElement) => void;
  onCancel: () => void;
}) {
  const { file, dates, replaces } = checking;
  return (
    <div className="admin-contract-check u-mb-4">
      <div className="admin-list-title">{file.name}</div>
      <div className="admin-list-sub u-mb-3">
        {replaces && <>Replaces {replaces.filename}. </>}
        {datesReadNote(dates)}
      </div>
      <form
        className="admin-form"
        onSubmit={(e) => {
          e.preventDefault();
          onSave(e.currentTarget);
        }}
      >
        <DateFields startsOn={dates.startsOn} endsOn={dates.endsOn} openEnded={dates.openEnded} />
        {error && <p className="u-sm u-err">{error}</p>}
        <div className="admin-form-actions">
          <button type="submit" className="admin-btn admin-btn--primary" disabled={saving}>
            {saving ? "Saving…" : "Save contract"}
          </button>
          <button type="button" className="admin-btn" disabled={saving} onClick={onCancel}>
            Cancel
          </button>
        </div>
      </form>
    </div>
  );
}

export function ContractEdit({
  row,
  href,
  reading,
  saving,
  error,
  afterDelete,
  onReplace,
  onSave,
  onDelete,
  onClose,
}: {
  row: ContractRow;
  href: string;
  reading: boolean;
  saving: boolean;
  error: string | null;
  afterDelete: string;
  onReplace: () => void;
  onSave: (form: HTMLFormElement) => void;
  onDelete: () => Promise<SaveResult>;
  onClose: () => void;
}) {
  const busy = reading || saving;
  return (
    <div className="admin-contract-check u-mb-4">
      <div className="admin-list-title">Edit contract</div>
      <div className="admin-list-sub u-mb-3">Submitted {formatDate(row.submittedAt)}</div>
      <div className="admin-contract-file u-mb-3">
        <strong>{row.filename}</strong>
        <a className="admin-btn" href={href} target="_blank" rel="noopener">
          Open PDF
        </a>
        <button type="button" className="admin-btn" disabled={busy} onClick={onReplace}>
          {reading ? "Reading the dates…" : "Replace PDF"}
        </button>
      </div>
      <form
        className="admin-form"
        onSubmit={(e) => {
          e.preventDefault();
          onSave(e.currentTarget);
        }}
      >
        <DateFields startsOn={row.startsOn} endsOn={row.endsOn} openEnded={row.endsOn === null} />
        {error && <p className="u-sm u-err">{error}</p>}
        <div className="admin-form-actions">
          <button type="submit" className="admin-btn admin-btn--primary" disabled={busy}>
            {saving ? "Saving…" : "Save changes"}
          </button>
          <button type="button" className="admin-btn" disabled={busy} onClick={onClose}>
            Cancel
          </button>
          <ConfirmButton
            label="Delete contract"
            title="Delete this contract?"
            body={`${row.filename} leaves this profile, and the team member can no longer open it. ${afterDelete}`}
            confirmLabel="Delete contract"
            disabled={busy}
            onConfirm={onDelete}
            onDone={onClose}
          />
        </div>
      </form>
    </div>
  );
}

/** The start and end of a contract, as both panels ask for them. */
function DateFields({ startsOn, endsOn, openEnded: initial }: { startsOn: string | null; endsOn: string | null; openEnded: boolean }) {
  const [openEnded, setOpenEnded] = useState(initial);
  return (
    <>
      <div className="admin-contract-check-dates">
        <div className="admin-field">
          <label className="admin-label" htmlFor="contract-starts-on">Start date</label>
          <input id="contract-starts-on" type="date" name="starts_on" className="admin-input" defaultValue={startsOn ?? ""} required />
        </div>
        <div className="admin-field">
          <label className="admin-label" htmlFor="contract-ends-on">End date</label>
          <input
            id="contract-ends-on"
            type="date"
            name="ends_on"
            className="admin-input"
            defaultValue={endsOn ?? ""}
            disabled={openEnded}
            required={!openEnded}
          />
        </div>
      </div>
      <div className="admin-field">
        <label className="admin-label admin-label--check">
          <input type="checkbox" name="open_ended" checked={openEnded} onChange={(e) => setOpenEnded(e.target.checked)} />
          No end date (open-ended contract)
        </label>
      </div>
    </>
  );
}
