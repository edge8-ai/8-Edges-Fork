"use client";

import { useRef, useState } from "react";
import { resumableUploadToSignedPath, type ResumableHandle } from "@/kernel/ui/upload";
import type { Result } from "@/kernel/data/result";
import type { MayProp } from "@/kernel/identity/may-prop";
import { DOCUMENT_KIND_LABEL, type DocumentKind } from "@/entities/reimbursements/lib/claim-labels";
import { readLine, type Filled, type ReadFields } from "@/entities/reimbursements/lib/form-fill";
import { hasJoined } from "@/entities/reimbursements/lib/join-rules";
import type { MyItem } from "@/entities/reimbursements/lib/my-claims";
import type { OwnerRemoval } from "@/entities/reimbursements/lib/retention-rules";
import { cancelOwnUpload, confirmOwnUpload, markOwnItemRemoved, refileOwnDocument, removeOwnItem, startOwnDrop, unjoinOwnDocument } from "../actions";
import { removeOwnItemFile, startOwnItemFile } from "../item-file-actions";

// The files of the receipt form (O1.164). A file is stored against a receipt,
// so a new entry's first file starts one, exactly as a dropped file does
// (RB.9), and the form is then saved over it; Cancel, or taking the file off,
// takes that receipt away again. A page closed halfway leaves the file on the
// claim as an ordinary dropped receipt, never a file nobody can see. A receipt
// already saved gets its file added to it and taken off it. What a file is can
// be changed in either, and is filed on Save, as Edit's other form does it
// (AmountsForm): until then nothing on the claim has moved.

export type FormFile = {
  id: string;
  /** What the claim holds it as; `kind` is what the form holds it as until Save. */
  savedKind: DocumentKind;
  kind: DocumentKind;
  /** A bank deduction or red invoice joined to this receipt, which Unjoin gives back a row of its own. */
  joined: boolean;
  name: string;
  size: number | null;
  mimeType: string | null;
  /** The photo itself while the page that attached it is open; null for a PDF, or a file attached before. */
  preview: string | null;
  /** What became of it, in a sentence. */
  line: string;
};
export type SendingFile = { name: string; size: number; preview: string | null; state: "starting" | "uploading" | "reading"; progress: number };

/** What a claim that keeps every receipt records about an entry that was never saved. */
const NEVER_SAVED = "The entry was cancelled before it was saved.";
const SHOWN_INLINE = new Set(["image/jpeg", "image/png", "image/webp"]);

function filesOf(item: MyItem | undefined): FormFile[] {
  const documents = item?.documents ?? [];
  return documents
    .filter((d) => !d.replacedAt)
    .map((d) => ({
      id: d.id,
      savedKind: d.kind,
      kind: d.kind,
      joined: (d.kind === "bank_deduction" || d.kind === "red_invoice") && hasJoined(documents, d.kind),
      name: d.filename,
      size: d.sizeBytes,
      mimeType: d.mimeType,
      preview: null,
      line: "Attached",
    }));
}

export function useFormFiles({
  claimId,
  item,
  removal,
  may,
  onEntry,
  onRead,
  onTakenOff,
}: {
  claimId: string;
  /** The receipt being edited; none while a new one is being typed. */
  item?: MyItem;
  removal: OwnerRemoval;
  /** Without reimbursements.mine the form is hidden (ADR 0014), and nothing is sent from here either. */
  may: MayProp;
  /** The receipt a new entry's file started, so the list can leave it out while the form is open; null once it is gone. */
  onEntry: (itemId: string | null) => void;
  /** A file was read: fills the form's empty fields and answers which. */
  onRead: (read: ReadFields, transfer: boolean) => Filled;
  /** A file went: the form empties what it had filled in. */
  onTakenOff: () => void;
}) {
  const [files, setFiles] = useState<FormFile[]>(() => filesOf(item));
  const [entryId, setEntryId] = useState<string | null>(null);
  const [sending, setSending] = useState<SendingFile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const flight = useRef<{ handle: ResumableHandle; fileId: string } | null>(null);
  /** The form was cancelled: an answer still on its way back changes nothing. */
  const closed = useRef(false);

  const entry = (id: string | null) => {
    setEntryId(id);
    onEntry(id);
  };
  /** Takes the receipt a new entry's file started off the claim, by the claim's own kind of removal. */
  const takeEntryOff = (id: string): Promise<Result> => (removal === "delete" ? removeOwnItem(claimId, id) : markOwnItemRemoved(claimId, id, NEVER_SAVED));
  const dropEntry = async (id: string): Promise<Result> => {
    const gone = await takeEntryOff(id);
    if (gone.ok) entry(null);
    return gone;
  };

  async function attach(list: File[]) {
    const file = list[0];
    if (!may["reimbursements.mine"] || !file || sending || files.length > 0) return;
    if (list.length > 1) return setError("One file here. Drop the others on the claim, and each becomes a receipt of its own.");
    setError(null);
    const preview = SHOWN_INLINE.has(file.type) ? URL.createObjectURL(file) : null;
    setSending({ name: file.name, size: file.size, preview, state: "starting", progress: 0 });
    const declared = { name: file.name, size: file.size, type: file.type };
    const fail = (why: string) => {
      flight.current = null;
      if (preview) URL.revokeObjectURL(preview);
      setSending(null);
      setError(why);
    };

    let started: { fileId: string; bucket: string; path: string; token: string };
    let newItem: string | null = null;
    if (item) {
      const res = await startOwnItemFile(item.id, declared);
      if (!res.ok) return fail(res.error);
      started = res;
    } else {
      const res = await startOwnDrop(claimId, declared);
      if (!res.ok) return fail(res.error);
      started = res;
      newItem = res.itemId;
    }
    if (closed.current) {
      // Cancelled while the upload was being set up: what it set up goes too.
      await cancelOwnUpload(started.fileId);
      if (newItem) await takeEntryOff(newItem);
      return;
    }
    if (newItem) entry(newItem);
    /** An upload that did not land leaves nothing: not the file, nor the receipt made for it alone. */
    const undo = async (why: string, cancel: boolean) => {
      if (closed.current) return;
      if (cancel) await cancelOwnUpload(started.fileId);
      if (newItem) await dropEntry(newItem);
      fail(why);
    };
    const handle = resumableUploadToSignedPath({
      file,
      bucket: started.bucket,
      path: started.path,
      token: started.token,
      onProgress: (sent) => setSending((s) => s && { ...s, progress: file.size > 0 ? sent / file.size : 1 }),
      onError: (why) => void undo(why === "refused" ? "The storage refused the file. Check its type and size." : "The upload stopped. Try again.", true),
      onSuccess: async () => {
        flight.current = null;
        setSending((s) => s && { ...s, state: "reading", progress: 1 });
        const confirmed = await confirmOwnUpload(claimId, started.fileId);
        if (closed.current) return;
        if (!confirmed.ok) return void undo(confirmed.error, false);
        const got = confirmed.read ? onRead(confirmed.read, confirmed.asDeduction) : { filled: [], movedToDong: false };
        const line = readLine({ ...got, readable: confirmed.read !== null, transfer: confirmed.asDeduction });
        setFiles([{ id: started.fileId, savedKind: confirmed.kind, kind: confirmed.kind, joined: false, name: file.name, size: file.size, mimeType: file.type, preview, line }]);
        setSending(null);
      },
    });
    flight.current = { handle, fileId: started.fileId };
    setSending((s) => s && { ...s, state: "uploading" });
  }

  /** Stops an upload in flight and clears what it left in the bucket. */
  async function stopFlight() {
    if (!flight.current) return;
    const { handle, fileId } = flight.current;
    flight.current = null;
    handle.abort();
    await cancelOwnUpload(fileId);
  }

  /** Remove while a file is still uploading: the form stays as it was typed. */
  async function stop() {
    await stopFlight();
    const gone = entryId ? await dropEntry(entryId) : ({ ok: true } as const);
    if (sending?.preview) URL.revokeObjectURL(sending.preview);
    setSending(null);
    setError(gone.ok ? null : gone.error);
  }

  /** Takes a file off: from a new entry with the receipt it started, from a saved receipt alone. */
  async function takeOff(file: FormFile): Promise<Result> {
    const gone = item ? await removeOwnItemFile(claimId, file.id) : entryId ? await dropEntry(entryId) : ({ ok: true } as const);
    if (!gone.ok) return gone;
    if (file.preview) URL.revokeObjectURL(file.preview);
    setFiles((prev) => prev.filter((f) => f.id !== file.id));
    onTakenOff();
    return gone;
  }

  /** What its owner says the file is, held until Save. */
  function setKind(file: FormFile, kind: DocumentKind) {
    const line =
      kind === file.savedKind
        ? "Attached"
        : kind === "bank_deduction" && files.length === 1
          ? "Saving files it as a bank deduction. Say below why there is no receipt."
          : `Saving files it as a ${DOCUMENT_KIND_LABEL[kind].toLowerCase()}.`;
    setFiles((prev) => prev.map((f) => (f.id === file.id ? { ...f, kind, line } : f)));
  }

  /** Files each changed file as its owner set it. The form calls this once its own fields are right. */
  async function saveKinds(): Promise<Result> {
    for (const file of files.filter((f) => f.kind !== f.savedKind)) {
      const res = await refileOwnDocument(claimId, file.id, file.kind);
      if (!res.ok) return res;
      setFiles((prev) => prev.map((f) => (f.id === file.id ? { ...f, savedKind: file.kind } : f)));
    }
    return { ok: true };
  }

  /** Puts a joined bank deduction or red invoice back on a row of its own (RB.26). */
  async function unjoin(file: FormFile): Promise<boolean> {
    if (!item) return false;
    setError(null);
    const res = await unjoinOwnDocument(claimId, item.id, file.id);
    if (res.ok) setFiles((prev) => prev.filter((f) => f.id !== file.id));
    else setError(res.error);
    return res.ok;
  }

  /** Cancel on the form: stops an upload in flight, and takes away the receipt a new entry's file started. */
  async function abandon(): Promise<Result> {
    closed.current = true;
    await stopFlight();
    const gone = entryId ? await dropEntry(entryId) : ({ ok: true } as const);
    // The form stays open to say why, so it listens again.
    if (!gone.ok) closed.current = false;
    return gone;
  }

  return { files, entryId, sending, error, attach, stop, takeOff, setKind, saveKinds, unjoin, abandon };
}
