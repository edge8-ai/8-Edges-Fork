import type { SalesProfile, StageKey } from "./profile";

// A profile's stages, found on crm's pipeline. crm keeps the stages a deal
// moves through; the profile says what each means. They meet by name, in any
// case, and must agree on whether the stage is open, won or lost, since crm
// decides a deal's status from its own.

export type CrmStage = { id: string; name: string; is_won: boolean; is_lost: boolean };
/** A stage of the profile, with the id crm knows it by. */
export type SalesStage = { id: string; key: StageKey; name: string };

const outcomeOf = (s: CrmStage) => (s.is_won ? "won" : s.is_lost ? "lost" : "open");

export function matchStages(profile: SalesProfile, onCrm: readonly CrmStage[]): { stages: SalesStage[]; problems: string[] } {
  const byName = new Map(onCrm.map((s) => [s.name.trim().toLowerCase(), s]));
  const stages: SalesStage[] = [];
  const problems: string[] = [];
  for (const stage of profile.stages) {
    const found = byName.get(stage.name.toLowerCase());
    if (!found) problems.push(`The stage "${stage.name}" is not on the pipeline.`);
    else if (outcomeOf(found) !== stage.outcome) problems.push(`The stage "${stage.name}" is ${outcomeOf(found)} on the pipeline, and ${stage.outcome} in the profile.`);
    else stages.push({ id: found.id, key: stage.key, name: stage.name });
  }
  return { stages, problems };
}
