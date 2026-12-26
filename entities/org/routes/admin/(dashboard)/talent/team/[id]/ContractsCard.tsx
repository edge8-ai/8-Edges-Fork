"use client";

import { useRef, useState, useTransition } from "react";
import { formatDate } from "@/kernel/ui/format";
import { putToSignedUrl } from "@/kernel/ui/upload";
import { MAX_CONTRACT_BYTES, afterDeleting, currentContract, type ContractRow } from "@/entities/org/lib/contracts-shared";
import type { SaveResult } from "../actions";
import type { ContractReadResult, ContractSaveResult, ContractUploadResult } from "./contract-actions";
import { ContractCheck, ContractEdit, type Checking } from "./ContractPanels";
import { ContractsTable } from "./ContractsTable";

// The Contracts card on the team member profile (T1.107, prototype approved
// 2026-12-18). HR uploads the signed PDF; the server reads the start and end
// dates from it; HR checks them in the panel and saves. The PDF goes straight
// to private storage, since a scan is often larger than a server action may
// carry; no contract is on file until Save contract, and Cancel discards it.
//
// Every contract stays listed with the day it was submitted (T1.110, prototype
// approved 2026-12-22). Edit corrects its dates, replaces its PDF or deletes
// it. A replacement goes through the same check panel, naming what it replaces.

const DROPPED = { ok: false as const, error: "That did not go through. Check your connection and try again." };

function range(c: Pick<ContractRow, "startsOn" | "endsOn">): string {
  return `${formatDate(c.startsOn)} → ${c.endsOn ? formatDate(c.endsOn) : "No end date"}`;
}

export function ContractsCard({
  teamMemberId,
  contracts,
  today,
  startAction,
  readAction,
  discardAction,
  saveAction,
  saveDatesAction,
  deleteAction,
}: {
  teamMemberId: string;
  contracts: ContractRow[];
  today: string;
  startAction: () => Promise<ContractUploadResult>;
  readAction: (path: string) => Promise<ContractReadResult>;
  discardAction: (path: string) => Promise<SaveResult>;
  saveAction: (formData: FormData) => Promise<ContractSaveResult>;
  saveDatesAction: (contractId: string, formData: FormData) => Promise<ContractSaveResult>;
  deleteAction: (contractId: string) => Promise<SaveResult>;
}) {
  const fileInput = useRef<HTMLInputElement>(null);
  // The contract the next picked file replaces; null when it is a new one.
  const replacing = useRef<ContractRow | null>(null);
  const [checking, setChecking] = useState<Checking | null>(null);
  const [editing, setEditing] = useState<ContractRow | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [reading, startReading] = useTransition();
  const [saving, startSaving] = useTransition();
  const current = currentContract(contracts, today);
  const hrefOf = (c: ContractRow) => `/admin/talent/team/${teamMemberId}/contract/${c.id}`;

  function choose(replaces: ContractRow | null) {
    replacing.current = replaces;
    fileInput.current?.click();
  }

  function close() {
    setChecking(null);
    setEditing(null);
    setError(null);
  }

  function pick(file: File | undefined) {
    if (fileInput.current) fileInput.current.value = "";
    if (!file) return;
    const replaces = replacing.current;
    setError(null);
    setNote(null);
    if (file.size > MAX_CONTRACT_BYTES) {
      setError("The PDF is over 10 MB. Export a smaller copy.");
      return;
    }
    startReading(async () => {
      const slot = await startAction().catch(() => DROPPED);
      if (!slot.ok) return setError(slot.error);
      const put = await putToSignedUrl(slot.signedUrl, file, () => {});
      if (!put.ok) return setError(put.error ?? DROPPED.error);
      const res = await readAction(slot.path).catch(() => null);
      if (!res) {
        // The PDF is stored but no check panel will open on it, so nobody could
        // cancel it. If this fails too, the daily sweep removes it.
        void discardAction(slot.path).catch(() => {});
        return setError(DROPPED.error);
      }
      if (res.ok) setChecking({ file, path: slot.path, dates: res.dates, replaces });
      else setError(res.error);
    });
  }

  function save(form: HTMLFormElement) {
    if (!checking) return;
    const fd = new FormData(form);
    fd.set("path", checking.path);
    fd.set("filename", checking.file.name);
    fd.set("dates_read", JSON.stringify(checking.dates));
    if (checking.replaces) fd.set("replaces", checking.replaces.id);
    run(() => saveAction(fd));
  }

  function run(action: () => Promise<ContractSaveResult>) {
    setError(null);
    startSaving(async () => {
      const res = await action().catch(() => DROPPED);
      if (!res.ok) return setError(res.error);
      close();
      setNote(res.note ?? null);
    });
  }

  return (
    <div className="admin-card admin-section-card">
      <h2 className="admin-card-title">Contracts ({contracts.length})</h2>
      <dl className="admin-kv u-mb-4">
        <dt>Current contract</dt>
        <dd>{current ? range(current) : <span className="admin-cell-muted">None on file.</span>}</dd>
      </dl>

      {checking ? (
        <ContractCheck
          key={checking.file.name + checking.file.lastModified}
          checking={checking}
          saving={saving}
          error={error}
          onSave={save}
          onCancel={() => {
            // The panel closes at once; a failed discard is logged on the server.
            void discardAction(checking.path).catch(() => {});
            close();
          }}
        />
      ) : editing ? (
        <ContractEdit
          key={editing.id}
          row={editing}
          href={hrefOf(editing)}
          reading={reading}
          saving={saving}
          error={error}
          afterDelete={afterDeleting(editing, contracts, today)}
          onReplace={() => choose(editing)}
          onSave={(form) => run(() => saveDatesAction(editing.id, new FormData(form)))}
          onDelete={() => deleteAction(editing.id).catch(() => DROPPED)}
          onClose={close}
        />
      ) : (
        <div className="u-mb-4">
          <div className="u-row u-wrap">
            <button type="button" className="admin-btn" disabled={reading} onClick={() => choose(null)}>
              {reading ? "Reading the dates…" : "Upload contract PDF"}
            </button>
            <span className="admin-cell-muted u-sm">The dates are read from the file. Older contracts are kept below.</span>
          </div>
          {error && <p className="u-sm u-err u-mt-2">{error}</p>}
          {note && <p className="u-sm u-err u-mt-2">{note}</p>}
        </div>
      )}
      <input
        ref={fileInput}
        type="file"
        accept="application/pdf"
        hidden
        aria-label="Contract PDF"
        onChange={(e) => pick(e.target.files?.[0])}
      />

      {contracts.length > 0 && (
        <ContractsTable
          contracts={contracts}
          current={current}
          today={today}
          hrefOf={hrefOf}
          busy={checking !== null || reading || saving}
          onEdit={(c) => {
            setError(null);
            setNote(null);
            setEditing(c);
          }}
        />
      )}
    </div>
  );
}
