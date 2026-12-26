// Why someone left, in the two words Talent uses (T1.109). Resigned: they chose
// to leave. Terminated: the company ended it, or the contract expired. The
// column (team_members.termination_reason) stores codes, and these are the two
// a form may write. Client-safe: no imports, so a form may read it.
export const LEAVING_REASONS = ["voluntary", "involuntary"] as const;

export type LeavingReason = (typeof LEAVING_REASONS)[number];

export const LEAVING_REASON_LABEL: Record<LeavingReason, string> = {
  voluntary: "Resigned",
  involuntary: "Terminated",
};

// The column's check also allows older, finer codes. No form writes them any
// more, but one stored by another route still reads as one of the two words.
// "other" is left out: it does not say who ended it.
const OLDER_CODES: Record<string, LeavingReason> = {
  retirement: "voluntary",
  end_of_contract: "involuntary",
  redundancy: "involuntary",
};

export function isLeavingReason(value: string): value is LeavingReason {
  return (LEAVING_REASONS as readonly string[]).includes(value);
}

/** "Resigned" or "Terminated" for a stored code; null when none is recorded or the code does not say. */
export function leavingReasonLabel(code: string | null): string | null {
  if (!code) return null;
  if (isLeavingReason(code)) return LEAVING_REASON_LABEL[code];
  return Object.hasOwn(OLDER_CODES, code) ? LEAVING_REASON_LABEL[OLDER_CODES[code]] : null;
}
