import { firstStage, isOpenStage, kindOf, lostStage, stageLabel, stageOf, type KindKey, type SalesProfile, type StageKey } from "../profile";

// Which stage moves a person makes by hand, and what dropping a card on the
// board's column does. The opportunity's page and the board's drag go through
// the same door, so both ask this module. A move between two stages a kind
// climbs is by hand, back or forward, unless one of them comes with a step of
// its own (the profile's movedByHand). What the move needs is canMove's to say.

/** Why this move is not made by hand, in the words the person reads; null when it is. */
export function byHandRefusal(profile: SalesProfile, kind: KindKey, from: StageKey, to: StageKey): string | null {
  const lost = lostStage(profile);
  if (from === lost) return "A lost opportunity is not moved by hand.";
  if (to === lost) return isOpenStage(profile, from) ? null : `An opportunity at ${stageLabel(profile, from, kind)} is not marked lost.`;
  if (!kindOf(profile, kind).climbs.includes(to)) return `${kindOf(profile, kind).label} does not go to ${stageLabel(profile, to, kind)}.`;
  if (stageOf(profile, from).movedByHand && stageOf(profile, to).movedByHand) return null;
  return `Moving to ${stageLabel(profile, to, kind)} comes with its own step.`;
}

/**
 * What a card dropped on a column does, before anything is sent:
 * - stay: it was dropped where it was;
 * - refused: the move is not made by hand, with why (the card goes back);
 * - lost_reason: the lost stage asks for its reason first;
 * - move: send it through the same move the opportunity's page makes.
 */
export type Drop = { kind: "stay" } | { kind: "refused"; error: string } | { kind: "lost_reason" } | { kind: "move"; to: StageKey };

/** What dropping an opportunity of this kind at `from` on the `to` column does. */
export function dropOn(profile: SalesProfile, kind: KindKey, from: StageKey, to: StageKey): Drop {
  if (from === to) return { kind: "stay" };
  const refused = byHandRefusal(profile, kind, from, to);
  if (refused) return { kind: "refused", error: refused };
  return to === lostStage(profile) ? { kind: "lost_reason" } : { kind: "move", to };
}

/**
 * The board's columns for the cards at these stages, in the profile's order and the lost one last.
 * The stages every kind climbs are always there; one only some kinds reach is there once a card is
 * at it, so every card has its column and a board of one kind is not padded with another's stages.
 */
export function boardColumns(profile: SalesProfile, at: readonly StageKey[]): StageKey[] {
  const lost = lostStage(profile);
  const shared = (key: StageKey) => profile.kinds.every((k) => k.climbs.includes(key));
  const climbed = profile.stages.map((s) => s.key).filter((key) => key !== lost && (key === firstStage(profile) || shared(key) || at.includes(key)));
  return [...climbed, lost];
}
