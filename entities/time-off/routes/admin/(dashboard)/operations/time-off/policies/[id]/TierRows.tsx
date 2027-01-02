"use client";

import type { Dispatch, SetStateAction } from "react";

/** An entitlement tier as it is typed: a service year, and days rather than the stored hours. */
export type TierDraft = { fromYear: string; daysPerYear: string };

// The policy form's entitlement rows.
export function TierRows({ tiers, setTiers }: { tiers: TierDraft[]; setTiers: Dispatch<SetStateAction<TierDraft[]>> }) {
  return (
    <div className="admin-field">
      <span className="admin-label">Entitlement by service year</span>
      <p className="admin-cell-muted u-mb-1">Days a year from the given service year onward. Year 1 starts the day probation ends.</p>
      {tiers.map((t, i) => (
        <div className="admin-form-row" key={i}>
          <label className="admin-label u-w-120" htmlFor={`lp-tier-year-${i}`}>From year</label>
          <input
            id={`lp-tier-year-${i}`}
            className="admin-input admin-input--w-xs"
            type="number"
            min={1}
            step="1"
            value={t.fromYear}
            onChange={(e) => setTiers((cur) => cur.map((x, j) => (j === i ? { ...x, fromYear: e.target.value } : x)))}
          />
          <label className="admin-label u-w-120" htmlFor={`lp-tier-days-${i}`}>Days a year</label>
          <input
            id={`lp-tier-days-${i}`}
            className="admin-input admin-input--w-sm"
            type="number"
            min={0}
            step="0.5"
            value={t.daysPerYear}
            onChange={(e) => setTiers((cur) => cur.map((x, j) => (j === i ? { ...x, daysPerYear: e.target.value } : x)))}
          />
          <button
            type="button"
            className="admin-btn admin-btn--sm"
            disabled={tiers.length === 1}
            onClick={() => setTiers((cur) => cur.filter((_, j) => j !== i))}
          >
            Remove
          </button>
        </div>
      ))}
      <div>
        <button type="button" className="admin-btn admin-btn--sm" onClick={() => setTiers((cur) => [...cur, { fromYear: "", daysPerYear: "" }])}>
          Add a tier
        </button>
      </div>
    </div>
  );
}
