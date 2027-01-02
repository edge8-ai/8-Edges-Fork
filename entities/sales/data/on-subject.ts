import { peopleOnRecord } from "@/kernel/identity/team-people";
import { stageLabel, stageOf } from "../lib/profile";
import { openOnSubject, returningOnSubject } from "../lib/rules/on-subject";
import { opportunitiesAbout, type Opportunity } from "./opportunities";
import type { SalesPipeline } from "./pipeline";

/** What a subject typed on the form has already: enough to say so before a second one is added. */
export type AlreadyThere = {
  dealId: string;
  kind: string;
  stageName: string;
  holder: string | null;
  lastTouched: string;
  /** It is over, so the subject is coming back; `lostReason` says why it ended, when it was lost. */
  returning: boolean;
  lostReason: string | null;
};

/** For each of these subjects, the opportunity open on it, or else the one it is coming back from. */
export async function alreadyOn(pipeline: SalesPipeline, subjectIds: readonly string[]): Promise<Map<string, AlreadyThere>> {
  const { profile } = pipeline;
  const newestFirst = await opportunitiesAbout(pipeline, subjectIds);
  const open = openOnSubject(newestFirst, profile);
  const all = new Map<string, Opportunity>([...returningOnSubject(newestFirst, profile), ...open]);
  const names = await peopleOnRecord([...all.values()].flatMap((o) => (o.ownerId ? [o.ownerId] : [])));
  return new Map(
    [...all].map(([subjectId, o]) => [
      subjectId,
      {
        dealId: o.dealId,
        kind: o.kind,
        stageName: stageLabel(profile, o.stage.key, o.kind),
        holder: o.ownerId ? (names.get(o.ownerId)?.name ?? null) : null,
        lastTouched: o.details.last_activity_at ?? o.details.stage_entered_at,
        returning: !open.has(subjectId),
        lostReason: stageOf(profile, o.stage.key).outcome === "lost" ? o.details.lost_reason : null,
      },
    ]),
  );
}
