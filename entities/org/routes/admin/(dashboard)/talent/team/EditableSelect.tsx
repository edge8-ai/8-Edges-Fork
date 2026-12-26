"use client";

import { useState, type ReactNode } from "react";
import { humanize } from "@/kernel/ui/format";
import { stopEsc } from "@/kernel/ui/inline-edit-core";

// The team shelf's pickers: a value that opens a list in place. They sit beside
// the shelf rather than in it, as EditableText does, to keep that file readable.

// A value that opens a picker carries a small mark (HR.1). At rest an editable
// value looked exactly like a read-only one, so nothing said Department or
// Manager could be changed.
export function PickerButton({ onClick, disabled, children }: { onClick: () => void; disabled?: boolean; children: ReactNode }) {
  return (
    <button type="button" className="admin-editable admin-editable--picker" onClick={onClick} disabled={disabled}>
      <span className="admin-editable-value">{children}</span>
      <svg className="admin-editable-mark" width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
        <path d="M3 4.5l3 3 3-3" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </button>
  );
}

export function EditableSelect({
  value,
  options,
  onSave,
  render,
  placeholder = "Set…",
}: {
  value: string;
  options: { value: string; label: string }[];
  onSave: (v: string) => void;
  render?: (value: string) => ReactNode;
  placeholder?: string;
}) {
  const [editing, setEditing] = useState(false);

  if (!editing) {
    const shown = value ? (render ? render(value) : humanize(value)) : <span className="admin-editable-empty">{placeholder}</span>;
    return <PickerButton onClick={() => setEditing(true)}>{shown}</PickerButton>;
  }
  // Preserve an out-of-vocabulary stored value so selecting it back is possible.
  const hasValue = !value || options.some((o) => o.value === value);
  return (
    <select
      className="admin-select"
      autoFocus
      value={value}
      onKeyDown={stopEsc}
      onBlur={() => setEditing(false)}
      onChange={(e) => {
        setEditing(false);
        if (e.target.value !== value) onSave(e.target.value);
      }}
    >
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
      {!hasValue && <option value={value}>{value}</option>}
    </select>
  );
}
