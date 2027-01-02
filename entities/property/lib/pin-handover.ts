import { shortDay, zonedClock } from "@/kernel/config/dates";

// A pin whose item became a must do. The must-do step closes the pin's card into the must do's own
// and records it on both, so each can say what happened and point at the other:
//   the pin's card gains `became_must`: the must do's card, its title, and when the pin closed;
//   the must do's card gains `was_pinned`: the pin's card, who pinned it, and when.
// Pure, so a client component may import it.

export const WAS_PINNED = "was_pinned";
export const BECAME_MUST = "became_must";

/** On a must do's card: the pin it took over. `on` is when the pin was made. */
export type WasPinned = { card_id: string; by: string | null; by_name: string | null; on: string };
/** On a closed pin: the must do's card that carries it now. `on` is when the pin closed. */
export type BecameMust = { card_id: string; title: string; on: string };

/** A card's metadata as an object, or an empty one. */
export const metaOf = (metadata: unknown): Record<string, unknown> =>
  metadata && typeof metadata === "object" && !Array.isArray(metadata) ? (metadata as Record<string, unknown>) : {};

const text = (v: unknown): string | null => (typeof v === "string" && v.trim() !== "" ? v : null);

/** A card's `was_pinned`, or null when it has none or it is malformed. */
export function wasPinnedOf(metadata: unknown): WasPinned | null {
  const r = metaOf(metaOf(metadata)[WAS_PINNED]);
  const cardId = text(r.card_id);
  const on = text(r.on);
  return cardId && on ? { card_id: cardId, by: text(r.by), by_name: text(r.by_name), on } : null;
}

/** A card's `became_must`, or null when it has none or it is malformed. */
export function becameMustOf(metadata: unknown): BecameMust | null {
  const r = metaOf(metaOf(metadata)[BECAME_MUST]);
  const cardId = text(r.card_id);
  const title = text(r.title);
  const on = text(r.on);
  return cardId && title && on ? { card_id: cardId, title, on } : null;
}

const dayOf = (at: string, zone: string) => shortDay(zonedClock(at, zone).date);

/** What a must do's row says about the pin it took over: "You" to the person who pinned it, their name to anyone else. */
export function wasPinnedText(w: WasPinned, viewerPersonId: string | null, zone: string): string {
  const who = viewerPersonId && w.by === viewerPersonId ? "You" : w.by_name;
  const pinned = who ? `${who} pinned this on ${dayOf(w.on, zone)}.` : `This was pinned on ${dayOf(w.on, zone)}.`;
  return `${pinned} Now it's a must do, so the pin closed into this card.`;
}

/** What the must do's card says in its history when it takes over a pin. */
export const tookOverNote = (w: WasPinned, zone: string) => `Opened for a must do. It takes over ${w.by_name ? `${w.by_name}'s pin` : "a pin"} from ${dayOf(w.on, zone)}, now closed.`;
