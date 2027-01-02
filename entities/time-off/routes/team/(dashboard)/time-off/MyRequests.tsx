"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Badge } from "@/kernel/ui/Badge";
import { formatDate } from "@/kernel/ui/format";
import { countWorkingDays, formatDays, leaveTypeName, statusTone, type LeaveTypeOption } from "@/entities/time-off/client";
import type { OwnLeaveRow } from "@/entities/time-off/lib/time-off-view";
import { ownLeaveIsLocked } from "@/entities/time-off/lib/transitions";
import type { MayProp } from "@/kernel/identity/may-prop";
import { cancelOwnTimeOff } from "./actions";
import { SunIcon } from "./time-off-bits";

type Banner = { tone: "ok" | "err"; text: string };
// What every card needs beside its row, handed down by both lists.
type Shared = { may: MayProp; closed: string[]; ownTypes: LeaveTypeOption[]; today: string; autoApprove: boolean; onDone: (b: Banner) => void };

// One request as a card: its type, dates, length and status, and Cancel while
// it is still waiting or booked. Cancelling goes through the same scoped
// action the old table used, which refuses leave that is locked under a policy
// that approves itself, so the button is not offered there either.
function RequestCard({ may, r, closed, ownTypes, today, autoApprove, onDone }: Shared & { r: OwnLeaveRow }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const days = r.days ?? countWorkingDays(r.startDate, r.endDate, r.isHalfDay, closed);
  const canCancel = (r.status === "requested" || r.status === "approved") && !(autoApprove && ownLeaveIsLocked(r, today));
  const range =
    r.startDate === r.endDate
      ? formatDate(r.startDate) + (r.isHalfDay ? " (half)" : "")
      : `${formatDate(r.startDate)} → ${formatDate(r.endDate)}`;
  return (
    <li className={`to-req c-${r.leaveType}`}>
      <span className="to-tdot" aria-hidden="true" />
      <div className="u-min-0 to-req-body">
        <p className="to-req-t">{leaveTypeName(r.leaveType, ownTypes)} · {days > 0 ? formatDays(days) : "no working days"}</p>
        <p className="to-req-s">{range}{r.reason ? ` · ${r.reason}` : ""}</p>
      </div>
      <Badge tone={statusTone(r.status)}>{r.status}</Badge>
      {may["time-off.mine"] && canCancel && (
        <button
          type="button"
          className="admin-btn admin-btn--sm"
          disabled={busy}
          onClick={() =>
            start(async () => {
              const res = await cancelOwnTimeOff(r.id);
              if (res.ok) {
                onDone({ tone: "ok", text: "Request cancelled." });
                router.refresh();
              } else onDone({ tone: "err", text: res.error });
            })
          }
        >
          Cancel
        </button>
      )}
    </li>
  );
}

function Empty({ text }: { text: string }) {
  return (
    <div className="to-req-empty">
      <SunIcon className="to-empty-sun" />
      {text}
    </div>
  );
}

/** Every request, newest first: the List view. */
export function RequestList({ rows, ...shared }: Shared & { rows: OwnLeaveRow[] }) {
  if (rows.length === 0) return <Empty text="No time off requests yet." />;
  return (
    <ul className="to-req-list">
      {rows.map((r) => <RequestCard key={r.id} r={r} {...shared} />)}
    </ul>
  );
}

/** The side panel: waiting requests apart from the ones already decided. */
export function MyRequests({ rows, ...shared }: Shared & { rows: OwnLeaveRow[] }) {
  const pending = rows.filter((r) => r.status === "requested");
  const history = rows.filter((r) => r.status !== "requested");
  const [tab, setTab] = useState<"pending" | "history">(pending.length > 0 || history.length === 0 ? "pending" : "history");
  const shown = tab === "pending" ? pending : history;
  return (
    <section className="to-card to-panel" aria-labelledby="to-req-h">
      <h2 className="to-panel-h" id="to-req-h">My requests</h2>
      <div className="to-reqtabs" role="tablist" aria-label="My requests">
        <button type="button" role="tab" aria-selected={tab === "pending"} className={tab === "pending" ? "is-on" : ""} onClick={() => setTab("pending")}>
          Pending<b>{pending.length}</b>
        </button>
        <button type="button" role="tab" aria-selected={tab === "history"} className={tab === "history" ? "is-on" : ""} onClick={() => setTab("history")}>
          History<b>{history.length}</b>
        </button>
      </div>
      {shown.length === 0 ? (
        <Empty text={tab === "pending" ? "Nothing waiting." : "No time off taken yet."} />
      ) : (
        <ul className="to-req-list">
          {shown.map((r) => <RequestCard key={r.id} r={r} {...shared} />)}
        </ul>
      )}
    </section>
  );
}
