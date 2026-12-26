import { businessDate, diffDays } from "@/kernel/config/dates";
import { stageOf, type SalesProfile, type StageKey } from "../profile";

// Whether an opportunity has gone quiet. Its clock starts when it reaches its
// stage and restarts with each call, email or note logged there: a stage move
// resets the first timestamp and logging stamps the second, so the later of the
// two is the last thing that happened at this stage. A follow-up date is not
// read: booking one far off does not hide the flag.

/** What stalled reads of an opportunity: its stage and two timestamps, nothing else. */
export type StalledFacts = { stage: StageKey; stageEnteredAt: string; lastActivityAt: string | null };

/**
 * Stalled when its stage is one that stalls and more than the stage's days have passed with nothing
 * logged. `days` is how long it has been quiet ("Stalled · 8 days"). A closed stage never stalls,
 * whatever the profile says of it.
 */
export function stalled(opportunity: StalledFacts, profile: SalesProfile, today: string): { stalled: boolean; days: number } {
  const { stageEnteredAt, lastActivityAt } = opportunity;
  const since = lastActivityAt !== null && Date.parse(lastActivityAt) > Date.parse(stageEnteredAt) ? lastActivityAt : stageEnteredAt;
  const days = Math.max(0, diffDays(businessDate(since), today));
  const { outcome, stallsAfterDays } = stageOf(profile, opportunity.stage);
  return { stalled: outcome === "open" && stallsAfterDays !== undefined && days > stallsAfterDays, days };
}
