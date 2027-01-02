// Whether a line on an image says only what its post says. A line may be
// tightened or joined up so it reads as a complete thought, but its vocabulary
// is the post's. A number or a quantity the post does not state is always
// refused. Small grammar words are free and a line may bring two other words of
// its own, or no sentence could be shortened; whether it still means what the
// post means is the editor's to say (../ai/card-words.ts).

const FREE = new Set(
  ("a an the this that these those it its is are was were be been being am do does did has have had will would can could should " +
    "of to in on at for from by with as into about between like next after before while because each another and or but so if then than when where who whose what which how why here there " +
    "i me my we us our you your they them their he him his she her").split(" "),
);
const QUANTITIES = new Set(
  "all always any average best biggest both double every everyone few fewer fewest half highest least less lowest majority many minority more most never no nobody none often only quarter rarely some third top twice worst".split(" "),
);
const OWN_WORDS_ALLOWED = 2;
const NUMBERS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];
// A line that ends on one of these was cut off mid-sentence.
const DANGLING = new Set("a an the and or but of than because".split(" "));

function tokens(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/\bcan't\b/g, "can not")
    .replace(/\bwon't\b/g, "will not")
    .replace(/n't\b/g, " not")
    .replace(/'(s|re|ll|ve|d|m)\b/g, "")
    // Digits keep their separators, so "1.5" is one number and not a 1 and a 5.
    .match(/\p{N}+(?:[.,]\p{N}+)*\p{L}*|\p{L}+/gu) ?? [];
}

const numberOf = (w: string) => (NUMBERS.includes(w) ? String(NUMBERS.indexOf(w)) : w);
const isNumber = (w: string) => /^\p{N}/u.test(numberOf(w));

// The same word in another form: report and reporting, built and build, copy
// and copies.
function sameWord(a: string, b: string): boolean {
  const [short, long] = [a, b].map((w) => w.replace(/ies$/, "y")).sort((x, y) => x.length - y.length);
  if (short === long) return true;
  if (short.length < 3) return false;
  if (long.startsWith(short)) return true;
  let same = 0;
  while (same < short.length && short[same] === long[same]) same++;
  return same >= Math.max(4, short.length - 1);
}

/**
 * The words of a line to refuse, in order, each once: every number and quantity
 * the post does not state, and its other new words when there are too many.
 */
export function wordsNotInPost(line: string, post: string): string[] {
  const own = new Set(tokens(post).map(numberOf));
  const words = [...own].filter((w) => !isNumber(w));
  const claims = (w: string) => isNumber(w) || QUANTITIES.has(w);
  const added = [...new Set(tokens(line))].filter((w) => !FREE.has(w) && !own.has(numberOf(w)) && (claims(w) || !words.some((o) => sameWord(w, o))));
  return added.filter((w) => !claims(w)).length > OWN_WORDS_ALLOWED ? added : added.filter(claims);
}

/** Whether a line opens by pointing at something the image does not show. */
export const pointsElsewhere = (line: string) => /^\W*(it|its|this|that|these|those|they)\b/i.test(line);

/** Why a line reads as a piece cut out of a sentence, or null when it does not. */
export function fragmentError(line: string): string | null {
  const first = line.match(/[\p{L}\p{N}]/u)?.[0];
  if (first && first !== first.toUpperCase()) return "starts with a small letter, like the middle of a sentence. Write a complete thought";
  const last = tokens(line).at(-1);
  if (last && DANGLING.has(last)) return `ends on "${last}", as if it were cut off. Write a complete thought`;
  return null;
}
