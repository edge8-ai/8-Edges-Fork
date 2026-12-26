import { describe, expect, it } from "vitest";
import { PROFILE } from "./__fixtures__/profile";
import { matchStages, type CrmStage } from "./stage-match";

const onCrm = (): CrmStage[] => PROFILE.stages.map((s) => ({ id: `stage-${s.key}`, name: s.name, is_won: s.outcome === "won", is_lost: s.outcome === "lost" }));

describe("matchStages", () => {
  it("finds each stage by its name, in any case, in the profile's order", () => {
    const stages = onCrm().map((s) => ({ ...s, name: ` ${s.name.toUpperCase()} ` })).reverse();
    const { stages: found, problems } = matchStages(PROFILE, stages);
    expect(problems).toEqual([]);
    expect(found.map((s) => [s.key, s.id])).toEqual(PROFILE.stages.map((s) => [s.key, `stage-${s.key}`]));
  });

  it("says which stage is missing, and which crm closes another way", () => {
    const stages = onCrm().filter((s) => s.name !== "Survey").map((s) => (s.name === "Ordered" ? { ...s, is_won: false } : s));
    expect(matchStages(PROFILE, stages).problems).toEqual(['The stage "Survey" is not on the pipeline.', 'The stage "Ordered" is open on the pipeline, and won in the profile.']);
  });

  it("leaves a stage crm has and the profile does not alone", () => {
    expect(matchStages(PROFILE, [...onCrm(), { id: "x", name: "Someone else's", is_won: false, is_lost: false }]).problems).toEqual([]);
  });
});
