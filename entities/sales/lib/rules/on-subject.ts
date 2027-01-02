import { isOpenStage, kindOf, stageOf, type KindKey, type SalesProfile, type StageKey } from "../profile";

// What a subject has had before. A new enquiry about one that somebody is
// already working on goes to them, and so does one that comes back after being
// lost or finished, so a customer is not asked to start again with a stranger.

type OnSubject = { subjectId: string; kind: KindKey; stage: { key: StageKey } };

/** The newest open opportunity on each subject. Pass them newest first, here and below. */
export function openOnSubject<T extends OnSubject>(newestFirst: readonly T[], profile: SalesProfile): Map<string, T> {
  const open = new Map<string, T>();
  for (const o of newestFirst) if (!open.has(o.subjectId) && isOpenStage(profile, o.stage.key)) open.set(o.subjectId, o);
  return open;
}

/** Whether it has run its course: lost, or at the last stage its kind climbs. One won and still being delivered has not. */
const isFinished = (o: OnSubject, profile: SalesProfile): boolean => stageOf(profile, o.stage.key).outcome === "lost" || kindOf(profile, o.kind).climbs.at(-1) === o.stage.key;

/** The one a returning subject comes back from: its newest, when that has finished and nothing else on the subject is open. */
export function returningOnSubject<T extends OnSubject>(newestFirst: readonly T[], profile: SalesProfile): Map<string, T> {
  const open = openOnSubject(newestFirst, profile);
  const newest = new Map<string, T>();
  for (const o of newestFirst) if (!newest.has(o.subjectId)) newest.set(o.subjectId, o);
  return new Map([...newest].filter(([subjectId, o]) => !open.has(subjectId) && isFinished(o, profile)));
}
