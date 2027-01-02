import { isOpenStage, stageLabel, stageOf, type KindKey, type SalesProfile, type StageKey } from "../profile";
import { isDay } from "./field-values";
import { cadenceStepOf, type Cadence } from "./nurture-cadence";

// A value someone sets themselves rather than leaving to the rules: the next
// contact's day, or a lost one's step in the cadence. Setting one is written in
// the history in one form, which is how a screen can say it stands by hand.

type ByHandValue = "Next contact" | "Step";

/** The history's line, and what the person is told: "Next contact set by hand: Fri 4 Dec." */
export const byHandLine = (what: string, value: string): string => `${what} set by hand: ${value}.`;

export const stepSetLine = (cadence: Cadence, number: number): string => byHandLine("Step", cadenceStepOf(cadence, number - 1).name);

/** The next contact on a day someone names: today or later, on an open opportunity. */
export function checkNextContact(profile: SalesProfile, at: { stage: StageKey; kind: KindKey }, on: string, today: string): { ok: true; on: string } | { ok: false; error: string } {
  if (stageOf(profile, at.stage).outcome === "lost") return { ok: false, error: "A lost one's next contact moves to a month in Move to." };
  if (!isOpenStage(profile, at.stage)) return { ok: false, error: `It is at ${stageLabel(profile, at.stage, at.kind)}, so it has no next contact.` };
  if (!isDay(on)) return { ok: false, error: "Pick a day." };
  return on < today ? { ok: false, error: "Pick today or a later day." } : { ok: true, on };
}

/** Who logged a line and how, before what it says: "Call by Ann Example: ". */
const LOGGED = /^(?:Note|Call|Email|Text)(?: by [^:]+)?: /;

/** Whether this value stands as someone set it: the newest line that moves it is the one that set it by hand. Pass the history newest first. */
export function setByHandNow(history: readonly { text: string }[], what: ByHandValue, profile: SalesProfile): boolean {
  // A change to the record itself (its source, who holds it, another value) leaves this one as it was.
  const details = ["Source", ...profile.kinds.map((k) => k.rep.label)].flatMap((of) => [`${of} set: `, `${of} changed: `]);
  const moves = (said: string) => said.startsWith(`${what} set by hand:`) || !(/^[^:]+ set by hand:/.test(said) || details.some((d) => said.startsWith(d)));
  const latest = history.map((line) => line.text.replace(LOGGED, "")).find(moves);
  return latest?.startsWith(`${what} set by hand:`) ?? false;
}
