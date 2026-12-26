import { businessDate } from "@/kernel/config/dates";
import { firstStage, kindOf, lostStage, type KindKey, type SalesProfile, type StageKey } from "../profile";

// When an opportunity reached each stage, read from crm's stage log: every
// move, with the stage it went to and when. A dashboard counts an opportunity
// at a stage from the first day it reached that stage or any later one its kind
// climbs, so a jump ahead reaches the stages it passed that day too, and the
// funnel never narrows by a stage nobody stopped at. A move to the lost stage
// reaches nothing. A stage that stands apart is reached only by going there: it
// is a wait some take, not a step all pass.

/** One row of the stage log: the stage moved to, and when (an ISO timestamp). */
export type StageMove = { stage: StageKey; at: string };

function inOrder(moves: readonly StageMove[]): StageMove[] {
  return [...moves].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
}

/** The day each stage was first reached; the first stage's is the day the opportunity came in. */
export function stageReach(profile: SalesProfile, kind: KindKey, createdAt: string, moves: readonly StageMove[]): Partial<Record<StageKey, string>> {
  const { climbs } = kindOf(profile, kind);
  const apart = new Set(profile.stages.filter((s) => s.standsApart).map((s) => s.key));
  const sorted = inOrder(moves);
  const logged = sorted[0] ? businessDate(sorted[0].at) : null;
  const created = businessDate(createdAt);
  const reach: Partial<Record<StageKey, string>> = { [firstStage(profile)]: logged && logged < created ? logged : created };
  for (const move of sorted) {
    const at = climbs.indexOf(move.stage);
    for (let j = 1; j <= at; j++) if (j === at || !apart.has(climbs[j])) reach[climbs[j]] ??= businessDate(move.at);
  }
  return reach;
}

/** The stage an opportunity was at on a day's close; null before it came in. */
export function stageOn(profile: SalesProfile, createdAt: string, moves: readonly StageMove[], date: string): StageKey | null {
  let stage: StageKey | null = businessDate(createdAt) <= date ? firstStage(profile) : null;
  for (const move of inOrder(moves)) {
    if (businessDate(move.at) > date) break;
    stage = move.stage;
  }
  return stage;
}

/** The day an opportunity was last moved to the lost stage, or null if it never was. */
export function lostOn(profile: SalesProfile, moves: readonly StageMove[]): string | null {
  const last = inOrder(moves).filter((m) => m.stage === lostStage(profile)).at(-1);
  return last ? businessDate(last.at) : null;
}
