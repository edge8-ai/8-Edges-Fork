"use client";

import { useRef, useState, useTransition } from "react";
import type { OwnerRemoval } from "@/entities/reimbursements/lib/retention-rules";
import { RECEIPT_PICKER_ACCEPT } from "@/entities/reimbursements/lib/receipt-accept";
import type { MayProp } from "@/kernel/identity/may-prop";
import { ConfirmButton } from "@/kernel/ui/ConfirmButton";
import { formatBytes } from "@/kernel/ui/format";
import { Icon } from "@/kernel/ui/Icon";
import { openOwnFile } from "../actions";
import { KindPicker } from "./KindPicker";
import type { FormFile, useFormFiles } from "./useFormFiles";

// The receipt form's file (O1.164): a photo or PDF of the payment, one at a
// time, read to fill in what the person left empty. The box says what became
// of it and lets them say what it is when the AI read it wrong. On a receipt
// already saved, Remove acts on the claim at once, so it asks first; on a new
// entry the file goes with one click, because nothing has been saved yet.
// `may` carries reimbursements.mine from the page (ADR 0014): hiding is a
// courtesy, and each action's own guard is what refuses.
export function FileBox({
  box,
  saved,
  removal,
  pending,
  may,
  onUnjoin,
}: {
  box: ReturnType<typeof useFormFiles>;
  /** Whether the form is changing a receipt already on the claim. */
  saved: boolean;
  removal: OwnerRemoval;
  pending: boolean;
  may: MayProp;
  onUnjoin: (file: FormFile) => void;
}) {
  const [drag, setDrag] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const files = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  const { sending } = box;
  const off = pending || busy;

  const picked = (input: HTMLInputElement | null) => {
    const list = input?.files ? Array.from(input.files) : [];
    if (input) input.value = "";
    setError(null);
    void box.attach(list);
  };
  const open = (fileId: string) =>
    start(async () => {
      setError(null);
      const res = await openOwnFile(fileId);
      if (!res.ok) return setError(res.error);
      window.open(res.url, "_blank", "noopener");
    });
  const takeOff = (file: FormFile) =>
    start(async () => {
      setError(null);
      const res = await box.takeOff(file);
      if (!res.ok) setError(res.error);
    });
  const said = error ?? box.error;
  if (!may["reimbursements.mine"]) return null;

  return (
    <div className="admin-field">
      <span className="admin-label">Photo or file of the payment</span>
      {sending ? (
        <div className="admin-box admin-rb-file">
          <Thumb preview={sending.preview} alt={`The photo ${sending.name}`} />
          <span className="u-stack u-gap-1 u-grow">
            <Name name={sending.name} size={sending.size} />
            <span className="admin-hint" aria-live="polite">
              {sending.state === "reading" ? "Reading the file…" : "Uploading…"}
            </span>
            {sending.state === "uploading" && (
              <span className="admin-progress" role="progressbar" aria-label="Uploading" aria-valuenow={Math.round(sending.progress * 100)} aria-valuemin={0} aria-valuemax={100}>
                <span className="admin-progress-fill" data-p={String(Math.min(100, Math.round(sending.progress * 10) * 10))} />
              </span>
            )}
          </span>
          {sending.state === "uploading" && (
            <button type="button" className="admin-link-btn" onClick={() => void box.stop()}>
              Remove
            </button>
          )}
        </div>
      ) : box.files.length > 0 ? (
        box.files.map((file) => (
          <div key={file.id} className="admin-box admin-rb-file">
            <Thumb preview={file.preview} alt={`The photo ${file.name}`} />
            <span className="u-stack u-gap-1 u-grow">
              <Name name={file.name} size={file.size} onOpen={off ? undefined : () => open(file.id)} />
              <span className="admin-hint" aria-live="polite">
                {file.line}
              </span>
              <span className="u-self-start">
                <KindPicker filename={file.name} mimeType={file.mimeType} kind={file.kind} disabled={off} onKind={(kind) => box.setKind(file, kind)} />
              </span>
            </span>
            {file.joined && (
              <button type="button" className="admin-link-btn" disabled={off} onClick={() => onUnjoin(file)}>
                Unjoin
              </button>
            )}
            {saved ? (
              <ConfirmButton
                className="admin-link-btn"
                label="Remove"
                disabled={off}
                title={`Remove ${file.name}?`}
                body={
                  removal === "delete"
                    ? "The file is deleted from this draft. The receipt and what you typed stay."
                    : "This claim was submitted before, so the file stays on it, marked replaced. The receipt and what you typed stay."
                }
                confirmLabel="Remove"
                onConfirm={() => box.takeOff(file)}
              />
            ) : (
              <button type="button" className="admin-link-btn" disabled={off} onClick={() => takeOff(file)}>
                Remove
              </button>
            )}
          </div>
        ))
      ) : (
        <div className="u-stack u-gap-2">
          <div
            className={`admin-gallery-drop admin-gallery-drop--slim${drag ? " is-drag" : ""}`}
            role="button"
            tabIndex={0}
            aria-label="Add a photo or file of the payment: drop a file here or choose one"
            onClick={() => files.current?.click()}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                files.current?.click();
              }
            }}
            onDragOver={(e) => {
              e.preventDefault();
              setDrag(true);
            }}
            onDragLeave={() => setDrag(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDrag(false);
              setError(null);
              void box.attach(Array.from(e.dataTransfer.files));
            }}
          >
            <span className="admin-gallery-drop-title">
              <span className="admin-hint-pointer">Drop a file here, or click to choose</span>
              <span className="admin-hint-touch">Tap to choose a file</span>
            </span>
            <span className="admin-gallery-drop-sub">A photo or PDF, up to 25 MB. It is read to fill in empty fields.</span>
          </div>
          <div>
            <button type="button" className="admin-btn admin-btn--sm" onClick={() => camera.current?.click()}>
              Take a photo
            </button>
          </div>
        </div>
      )}
      <input ref={files} type="file" className="u-hidden-input" accept={RECEIPT_PICKER_ACCEPT} onChange={(e) => picked(e.currentTarget)} />
      <input ref={camera} type="file" className="u-hidden-input" accept="image/*" capture="environment" onChange={(e) => picked(e.currentTarget)} />
      {said && (
        <div className="admin-alert admin-alert--err" role="alert">
          {said}
        </div>
      )}
    </div>
  );
}

function Name({ name, size, onOpen }: { name: string; size: number | null; onOpen?: () => void }) {
  return (
    <span className="u-truncate">
      {onOpen ? (
        <button type="button" className="admin-link-btn" onClick={onOpen}>
          {name}
        </button>
      ) : (
        <span className="u-strong">{name}</span>
      )}
      {size !== null && <span className="admin-cell-muted"> · {formatBytes(size)}</span>}
    </span>
  );
}

/** The photo just attached, or a paperclip for a PDF and for a file attached before. */
function Thumb({ preview, alt }: { preview: string | null; alt: string }) {
  if (!preview) {
    return (
      <span className="admin-img-thumb admin-rb-thumb" aria-hidden>
        <Icon name="paperclip" />
      </span>
    );
  }
  // eslint-disable-next-line @next/next/no-img-element -- a photo still in the browser, which the image optimizer cannot fetch
  return <img src={preview} alt={alt} className="admin-img-thumb admin-rb-thumb" />;
}
