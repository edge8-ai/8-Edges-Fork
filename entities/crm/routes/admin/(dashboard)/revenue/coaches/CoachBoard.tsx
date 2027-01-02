"use client";

import { useState } from "react";
import { KanbanBoard, type KanbanColumn } from "@/kernel/ui/KanbanBoard";
import { STAGE_CONTRACT, STAGE_DISCOVERY, STAGE_LOST, STAGE_PROPOSAL, STAGE_WON } from "@/kernel/ui/stageColors";
import { DetailDrawer } from "@/kernel/ui/DetailDrawer";
import { Badge } from "@/kernel/ui/Badge";
import { formatDate } from "@/kernel/ui/format";
import { useServerSyncedState } from "@/kernel/ui/hooks/useServerSyncedState";
import type { MayProp } from "@/kernel/identity/may-prop";
import type { CoachRow } from "@/entities/crm/lib/coaches";
import { COACH_BOARD_STAGES, COACH_STAGE_HINT, COACH_STAGE_LABEL, type CoachStage } from "@/entities/crm/lib/coaches-shapes";
import { moveCoach } from "@/entities/crm/lib/coaches-actions";
import { CoachDetail } from "./CoachDetail";

// The coach pipeline as a board: one card per practice we have spoken to, one
// lane per stage. A card carries no amount, because a coach is a partner and
// the money is on the sales deals the practice referred.
//
// First Sale is earned: a practice with a won referral sits there whatever its
// row says (effectiveCoachStage), so such a card cannot be dragged back.

const ACCENT: Record<CoachStage, string> = {
  lead: STAGE_LOST,
  qualify: STAGE_DISCOVERY,
  proposal: STAGE_PROPOSAL,
  agreement: STAGE_CONTRACT,
  first_sale: STAGE_WON,
  lost: STAGE_LOST,
};

const COLUMNS: KanbanColumn[] = COACH_BOARD_STAGES.map((s) => ({ id: s, label: COACH_STAGE_LABEL[s], accent: ACCENT[s] }));

type Card = CoachRow & { columnId: string };

const ATOM = "crm.pipeline";

export function CoachBoard({ coaches, may }: { coaches: CoachRow[]; may: MayProp }) {
  const canWork = may[ATOM] === true;
  const [rows, setRows, { pending, run }] = useServerSyncedState(coaches);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [losing, setLosing] = useState<string | null>(null);
  const [reason, setReason] = useState("");

  const cards: Card[] = rows.filter((r) => r.shownStage !== "lead").map((r) => ({ ...r, columnId: r.shownStage }));
  const selected = rows.find((r) => r.id === selectedId) ?? null;
  const losingRow = rows.find((r) => r.id === losing) ?? null;

  function write(id: string, stage: CoachStage, lostReason?: string) {
    setError(null);
    setRows((rs) => rs.map((r) => (r.id === id ? { ...r, stage, shownStage: stage } : r)));
    void run(() => moveCoach({ id, stage, lostReason }), { onError: (message) => setError(`Could not move the card: ${message}`) });
  }

  function move(cardId: string, toColumnId: string) {
    if (!canWork) return;
    if (toColumnId === "lost") {
      setReason("");
      setLosing(cardId);
      return;
    }
    write(cardId, toColumnId as CoachStage);
  }

  return (
    <>
      {error && <div className="admin-alert admin-alert--err u-mb-3">{error}</div>}
      {losingRow && (
        <div className="admin-section-card u-mb-3">
          <div className="admin-field">
            <label htmlFor="coach-lost-reason">Why is {losingRow.company.name} lost?</label>
            <input id="coach-lost-reason" className="admin-input" value={reason} onChange={(e) => setReason(e.target.value)} />
          </div>
          <span className="u-row u-gap-2 u-mt-2">
            <button
              type="button"
              className="admin-btn admin-btn--primary"
              disabled={!reason.trim()}
              onClick={() => {
                write(losingRow.id, "lost", reason);
                setLosing(null);
              }}
            >
              Mark lost
            </button>
            <button type="button" className="admin-btn" onClick={() => setLosing(null)}>
              Cancel
            </button>
          </span>
        </div>
      )}

      <KanbanBoard<Card>
        columns={COLUMNS}
        cards={cards}
        onMove={move}
        disabled={pending > 0 || !canWork}
        isDragDisabled={(c) => c.won > 0 && c.shownStage === "first_sale"}
        onCardClick={(c) => setSelectedId(c.id)}
        cardLabel={(c) => c.company.name}
        emptyLabel={(col) => COACH_STAGE_HINT[col.id as CoachStage]}
        renderCard={(c) => (
          <>
            <div className="admin-kanban-card-title">{c.company.name}</div>
            <div className="admin-kanban-card-sub">{[c.leadCoach?.name, c.areaServed].filter(Boolean).join(" · ") || "No lead coach yet"}</div>
            <div className="admin-kanban-card-meta">
              {c.framework && <Badge tone="info">{c.framework}</Badge>}
              {c.coachCount != null && <Badge>{c.coachCount === 1 ? "Solo" : `Team of ${c.coachCount}`}</Badge>}
              {c.systemBuilt && <Badge tone="ok">System built</Badge>}
              {c.aiOfficerCertified && <Badge tone="ok">AI Officer</Badge>}
            </div>
            {c.referred > 0 && (
              <div className="admin-kanban-card-sub">
                {c.referred} referred · {c.won} won
              </div>
            )}
            {c.shownStage === "lost" ? (
              c.lostReason && <div className="admin-kanban-card-sub">{c.lostReason}</div>
            ) : (
              <div className={`admin-kanban-card-sub${c.nextStep ? "" : " u-strong u-err"}`}>
                {c.nextStep ? `→ ${c.nextStep}${c.nextStepDate ? ` · ${formatDate(c.nextStepDate)}` : ""}` : "No next step"}
              </div>
            )}
          </>
        )}
      />

      <DetailDrawer open={!!selected} onClose={() => setSelectedId(null)} eyebrow={selected ? COACH_STAGE_LABEL[selected.shownStage] : ""} title={selected?.company.name ?? "Coach"}>
        {selected && <CoachDetail key={selected.id} coach={selected} may={may} />}
      </DetailDrawer>
    </>
  );
}
