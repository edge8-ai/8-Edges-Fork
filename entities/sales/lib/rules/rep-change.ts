import type { ProfileKind } from "../profile";

// Giving one opportunity to someone else. The rep is the deal's owner. A
// handover moves one person's whole book; this moves one open opportunity, to
// someone on its kind's rota.

/** A pick as it is saved: only someone on the kind's rota. `changed` is false when they already have it, so nothing is written or noted. */
export function checkRepPick(
  pick: { to: string; current: string | null },
  rota: readonly string[],
  kind: ProfileKind,
): { ok: true; changed: boolean } | { ok: false; error: string } {
  if (!rota.includes(pick.to)) return { ok: false, error: `Pick someone on the ${kind.rep.noun} rota.` };
  return { ok: true, changed: pick.to !== pick.current };
}

/** The activity line for a change: "Designer set: Ann" where nobody had it, "Designer changed: Ann → Bo" after. */
export function repChangeNote(kind: ProfileKind, before: string | null, after: string): string {
  return before ? `${kind.rep.label} changed: ${before} → ${after}` : `${kind.rep.label} set: ${after}`;
}
