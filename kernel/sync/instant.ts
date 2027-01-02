/**
 * A timestamp from either side of a sync, to the second, or null when there is none.
 *
 * Two systems print one instant differently (a `Z` or an offset, none to seven
 * fractional digits, a space for the `T`), and comparing the strings would call
 * every row out of date. Seconds are enough: a "last modified" moves by whole
 * edits. A bare timestamp is UTC. Anything else is refused, never guessed at.
 */
export function instant(text: string | null | undefined): number | null {
  if (!text) return null;
  const m = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}:\d{2})(?:\.\d+)?\s*(Z|[+-]\d{2}(?::?\d{2})?)?$/.exec(text.trim());
  if (!m) throw new Error(`not a timestamp: ${JSON.stringify(text)}`);
  const zone = !m[3] || m[3] === "Z" ? "Z" : `${m[3].slice(0, 3)}:${m[3].replace(":", "").slice(3) || "00"}`;
  return Date.parse(`${m[1]}T${m[2]}${zone}`);
}
