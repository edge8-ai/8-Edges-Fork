"use client";

import { useEffect, useState } from "react";

// Copies one value: a post's text, the campaign's blog link. The answer shows
// on the button for two seconds, then the label comes back, so "Copied" never
// stands beside text that changed since. The clipboard is refused outside a
// secure context; the button says so and the value stays on screen.
export function CopyButton({ text, label, className = "admin-btn admin-btn--sm" }: { text: string; label: string; className?: string }) {
  const [result, setResult] = useState<"copied" | "failed" | null>(null);

  useEffect(() => {
    if (!result) return;
    const timer = setTimeout(() => setResult(null), 2000);
    return () => clearTimeout(timer);
  }, [result]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setResult("copied");
    } catch {
      setResult("failed");
    }
  }

  return (
    <button type="button" className={className} onClick={copy} disabled={!text.trim()} aria-live="polite">
      {result === "copied" ? "Copied" : result === "failed" ? "Copy failed" : label}
    </button>
  );
}
