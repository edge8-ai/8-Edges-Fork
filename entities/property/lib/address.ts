// An address as a row says it. Property systems keep some address parts in capitals and end them
// with a state and a postcode; a list needs the street and the suburb, readable. Only what a screen
// says changes: the stored text stays as it came.

/**
 * A name typed in capitals, in title case, word by word. "D'ARC" reads "D'Arc" and "ST CLARE'S"
 * reads "St Clare's"; a unit's letters after its number stay as typed ("20AB"). Mixed case is left
 * as typed.
 */
function titleCaseIfCapitals(part: string): string {
  if (!/\p{Lu}/u.test(part) || part !== part.toUpperCase()) return part;
  return part.replace(/\p{L}+(?:'\p{L}+)*/gu, (word, at: number) => {
    if (at > 0 && /\d/.test(part[at - 1])) return word;
    return word
      .split("'")
      .map((piece, i) => (i > 0 && piece.length === 1 ? piece.toLowerCase() : piece.charAt(0) + piece.slice(1).toLowerCase()))
      .join("'");
  });
}

const partsOf = (address: string | null) => (address ?? "").split(",").map((p) => p.trim()).filter(Boolean);

/** A state and postcode, a postcode alone, or one of Australia's states with no postcode. */
const REGION = /\s+(?:(?:WA|NSW|VIC|QLD|SA|TAS|NT|ACT)|(?:[A-Z]{2,3}\s+)?\d{4,5})\s*$/i;

/** The suburb of an address: "1 Example St, Sampleton VIC 3000" reads as "Sampleton". */
export function suburbOf(address: string | null): string {
  const last = partsOf(address).pop();
  if (!last) return "No property";
  return titleCaseIfCapitals(last.replace(REGION, "").trim() || last);
}

/**
 * The street and suburb: "Unit 3, 9 Example St, Sampleton VIC 3000" reads as "Unit 3, 9 Example St,
 * Sampleton". A row leads with it: a suburb alone cannot be acted on without opening the record, and
 * could be two properties.
 */
export function placeOf(address: string | null): string {
  const parts = partsOf(address);
  return parts.length < 2 ? suburbOf(address) : `${parts.slice(0, -1).map(titleCaseIfCapitals).join(", ")}, ${suburbOf(address)}`;
}
