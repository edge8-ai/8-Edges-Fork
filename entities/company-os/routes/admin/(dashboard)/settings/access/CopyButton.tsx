"use client";

import { useState } from "react";

// Copy for a value Settings → Access shows once: an invite's temporary
// password, a new join link's address. The clipboard is refused outside a
// secure context, so a refusal is caught and the button keeps saying Copy; the
// value stays on screen to be copied by hand.
export function CopyButton({ text, className }: { text: string; className: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className={className}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setCopied(true);
        } catch {
          setCopied(false);
        }
      }}
    >
      {copied ? "Copied" : "Copy"}
    </button>
  );
}
