import { movesOfDeals } from "@/entities/crm";
import { stageReach, type StageMove } from "../lib/rules/stage-reach";
import type { StageKey } from "../lib/profile";
import type { Opportunity } from "./opportunities";
import { stageById } from "./pipeline";

/** An opportunity with every move it has made, and the day it first reached each stage. */
export type WithHistory = Opportunity & { moves: StageMove[]; reached: Partial<Record<StageKey, string>> };

export async function withHistory(opportunities: readonly Opportunity[]): Promise<WithHistory[]> {
  if (opportunities.length === 0) return [];
  const { pipeline } = opportunities[0];
  const moves = new Map<string, StageMove[]>();
  for (const move of await movesOfDeals(opportunities.map((o) => o.dealId))) {
    // A stage taken off the pipeline since is one nothing here counts.
    const stage = stageById(pipeline, move.to_stage_id);
    if (stage) moves.set(move.deal_id, [...(moves.get(move.deal_id) ?? []), { stage: stage.key, at: move.moved_at }]);
  }
  return opportunities.map((o) => {
    // One from before crm kept a log is where it is since it came in.
    const own = moves.get(o.dealId) ?? [{ stage: o.stage.key, at: o.createdAt }];
    return { ...o, moves: own, reached: stageReach(pipeline.profile, o.kind, o.createdAt, own) };
  });
}
