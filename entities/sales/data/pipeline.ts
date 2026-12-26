import { pipelineWithStages } from "@/entities/crm";
import type { SalesProfile, StageKey } from "../lib/profile";
import { matchStages, type SalesStage } from "../lib/stage-match";
import { readSalesProfile } from "./profile-store";

/** One way the company sells: its profile, and the crm pipeline and stages it runs on. */
export type SalesPipeline = { id: string; profileId: string; profile: SalesProfile; stages: SalesStage[] };

/** The profile and its pipeline do not fit together, so no page of it can be right. The message says what to put right. */
export class SalesNotReady extends Error {
  constructor(problems: readonly string[]) {
    super(`Sales is not ready: ${problems.join(" ")}`);
    this.name = "SalesNotReady";
  }
}

/** The pipeline a profile runs on, or SalesNotReady. Never half of one: a stage left out would hide the opportunities at it. */
export async function loadPipeline(profileId: string): Promise<SalesPipeline> {
  const stored = await readSalesProfile(profileId);
  if (!stored) throw new SalesNotReady(["there is no such profile."]);
  if (!stored.profile) throw new SalesNotReady(stored.problems);
  const pipeline = await pipelineWithStages(stored.profile.pipeline);
  if (pipeline?.id !== stored.pipelineId) throw new SalesNotReady([`the pipeline "${stored.profile.pipeline}" is not the one this profile was started on.`]);
  const { stages, problems } = matchStages(stored.profile, pipeline.stages);
  if (problems.length > 0) throw new SalesNotReady(problems);
  return { id: pipeline.id, profileId, profile: stored.profile, stages };
}

export const stageById = (pipeline: SalesPipeline, id: string | null): SalesStage | null => pipeline.stages.find((s) => s.id === id) ?? null;

/** A stage by its key. Throws on one the pipeline does not have: the caller read it from the profile. */
export function stageByKey(pipeline: SalesPipeline, key: StageKey): SalesStage {
  const stage = pipeline.stages.find((s) => s.key === key);
  if (!stage) throw new SalesNotReady([`there is no stage "${key}".`]);
  return stage;
}
