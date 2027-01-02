"use client";

import { useState } from "react";
import type { OneOnOne } from "@/entities/coaching/lib/data/profile";
import { setMinutesLink } from "@/entities/coaching/lib/actions";
import { larkMinutesUrl } from "@/kernel/config/lark";
import type { ActionResult } from "./shared";
import type { MayProp } from "@/kernel/identity/may-prop";

// The 1-1's Lark Minutes link: the recording when one is linked, otherwise a
// box to paste it. Its own component so the row stays within the file-size cap.
export function MinutesLinkBlock({
  m,
  run,
  busy,
  may,
}: {
  m: OneOnOne;
  run: (label: string, fn: () => Promise<ActionResult>, onOk?: () => void) => void;
  busy: boolean;
  may: MayProp;
}) {
  const [minutesUrl, setMinutesUrl] = useState("");
  return (
    <div className="admin-coach-block">
      <div className="admin-coach-block-head">
        <span className="admin-eyebrow">Lark Minutes</span>
      </div>
      {m.minutesToken && larkMinutesUrl(m.minutesToken) ? (
        <a
          href={larkMinutesUrl(m.minutesToken) as string}
          target="_blank"
          rel="noreferrer"
          className="admin-cell-muted"
        >
          Recording linked ({m.transcriptSource === "minutes_auto" ? "auto-detected" : "linked"}): open in Lark ↗
        </a>
      ) : m.minutesToken ? (
        // Linked, but with no workspace configured there is no URL to
        // open. Say so rather than falling back to the paste box, which
        // made a saved link look like a save that failed (2026-10-05).
        <div className="admin-cell-muted">
          Recording linked ({m.transcriptSource === "minutes_auto" ? "auto-detected" : "linked"})
        </div>
      ) : !may["surface.team"] ? (
        <div className="admin-cell-muted">No recording linked.</div>
      ) : (
        <div className="admin-coach-add-row">
          <input
            className="admin-input"
            placeholder="Paste the Lark Minutes link…"
            value={minutesUrl}
            onChange={(e) => setMinutesUrl(e.target.value)}
          />
          <button
            className="admin-btn admin-btn--sm"
            disabled={busy || !minutesUrl.trim()}
            onClick={() => {
              run("Minutes link", () => setMinutesLink(m.id, minutesUrl), () => setMinutesUrl(""));
            }}
          >
            Link
          </button>
        </div>
      )}
    </div>
  );
}
