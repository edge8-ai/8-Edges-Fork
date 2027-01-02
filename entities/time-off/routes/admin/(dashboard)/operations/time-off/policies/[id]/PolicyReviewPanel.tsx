"use client";

import { useEffect, useRef } from "react";
import type { BalanceMove, PolicyReview } from "@/entities/time-off/lib/policy-edit";

const days = (n: number | null) => (n === null ? "None" : `${n} d`);

function change(m: BalanceMove): { text: string; tone?: string } {
  if (m.before === m.after) return { text: "Same", tone: "admin-cell-muted" };
  // To or from no balance at all is a change with no size.
  if (m.before === null || m.after === null) return { text: "Changed", tone: "u-warn" };
  const by = Math.round((m.after - m.before) * 100) / 100;
  return by > 0 ? { text: `+${by} d`, tone: "admin-cell-strong" } : { text: `−${-by} d`, tone: "u-warn" };
}

function movedLine(review: PolicyReview): string {
  if (review.moved === 0) return "No balance changes today";
  return `${review.moved} of ${review.members} balances change${review.moved === 1 ? "s" : ""} today`;
}

function stayLine(review: PolicyReview): string {
  const same = review.members - review.moves.length;
  if (same === 0) return "Everyone on this policy is listed.";
  if (review.moves.length === 0) return `All ${review.members} members keep the same balance.`;
  return same === 1 ? "1 other member stays the same." : `${same} other members stay the same.`;
}

// What an edit would do, shown in place of the save button (O1.175). It takes
// focus when it opens, because the button that opened it is gone.
export function PolicyReviewPanel({
  review,
  pending,
  onSave,
  onBack,
}: {
  review: PolicyReview;
  pending: boolean;
  onSave: () => void;
  onBack: () => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);

  return (
    <section className="admin-policy-review" aria-labelledby="lp-review">
      <h3 id="lp-review" ref={heading} tabIndex={-1} className="admin-card-title">Review before saving</h3>

      <div>
        <p className="admin-label u-mb-1">What changes</p>
        {review.changes.map((c) => (
          <p key={c.label} className="admin-policy-change">
            <span>{c.label}</span>
            <span>
              {c.from !== null && <span className="admin-cell-muted">{c.from} → </span>}
              <strong>{c.to}</strong>
            </span>
          </p>
        ))}
      </div>

      <div>
        <p className="admin-label u-mb-1">{movedLine(review)}</p>
        {review.moves.length > 0 && (
          <p className="admin-cell-muted">
            Balances are worked out from each person&apos;s first day, so this edit changes past years too.
          </p>
        )}
      </div>

      {review.moves.length > 0 && (
        <div className="admin-table-wrap admin-table-wrap--flat">
          <table className="admin-table admin-table--phone">
            <thead>
              <tr>
                <th>Member</th>
                <th>Balance today</th>
                <th>After this edit</th>
                <th>Change</th>
                <th>{review.lostLabel}</th>
              </tr>
            </thead>
            <tbody>
              {review.moves.map((m) => {
                const by = change(m);
                return (
                  <tr key={m.id}>
                    <td className="admin-cell-strong admin-cell-phone-title">{m.name}</td>
                    <td data-label="Today">{days(m.before)}</td>
                    <td data-label="After">{days(m.after)}</td>
                    <td className="admin-policy-moved"><span className={by.tone}>{by.text}</span></td>
                    <td data-label={review.lostLabel}>
                      {m.lostBefore === m.lostAfter ? days(m.lostAfter) : `${days(m.lostBefore)} → ${days(m.lostAfter)}`}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {review.members > 0 && <p className="admin-cell-muted">{stayLine(review)}</p>}

      <div className="admin-form-actions">
        <button type="button" className="admin-btn admin-btn--primary" disabled={pending} onClick={onSave}>
          {pending ? "Saving…" : "Save policy"}
        </button>
        <button type="button" className="admin-btn" disabled={pending} onClick={onBack}>
          Keep editing
        </button>
      </div>
    </section>
  );
}
