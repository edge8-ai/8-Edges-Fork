import type { MustRule } from "./must";
import type { Resource } from "./source";

// Which things a person can tick here, and how the property system confirms the tick. Its own tick or
// close is the record, so a tick is offered only where that system has something to tick, and never
// kept only here.

/**
 * How a tick is confirmed: the system is asked at once, through the sync's own read of that resource,
 * or at the next sync (inspections have no "what changed since", so they are read all together).
 * Null: the system has nothing to tick for it.
 */
export type TickCheck = { at: "now"; read: Extract<Resource, "tasks" | "jobs"> } | { at: "sync" } | null;

/** How a tick on an item of this kind is confirmed; null for arrears, moving in or out, and a renewal. */
export function itemTick(kind: string): TickCheck {
  switch (kind) {
    case "task":
      return { at: "now", read: "tasks" };
    case "job":
    case "quote":
      return { at: "now", read: "jobs" };
    case "inspection":
      return { at: "sync" };
    default:
      return null;
  }
}

/** How each must-do rule's tick is confirmed: its steps are tasks in the system, all but an inspection's report. */
export const MUST_TICK: Record<MustRule, NonNullable<TickCheck>> = {
  arrears: { at: "now", read: "tasks" },
  final_report: { at: "now", read: "tasks" },
  dispute: { at: "now", read: "tasks" },
  inspection_report: { at: "sync" },
};
