// The learning notes every 1-1 ends on (T2.134): what each side learned since
// the last 1-1, the one thing to learn together and the one thing the member
// will try before the next one.
//
// The summariser returns them as structured fields rather than prose inside the
// recap, and this module renders them into the shared recap's draft. Rendering
// here rather than in the model keeps the section's headings the same every
// time, so the next 1-1's prep (which reads the last published shared recap)
// always finds the thing to try under the same words, and the coach can still
// edit any of it before publishing. Nothing here touches the database: the
// notes travel inside shared_summary_markdown, the column the recap already has.
import { z } from "zod/v4";
import type { RecapLanguage } from "./types";

// The structured-output API refuses minItems and maxItems, so the caps live
// here and are applied after the call (kernel/ai/response.ts).
export const MAX_LEARNED_ITEMS = 5;
export const MAX_LEARNING_CHARS = 400;

export const learningNotesOutput = z.object({
  member_learned: z.array(z.string()).describe("What the team member said they learned since the last 1-1, one short sentence each, in their own words where possible, written TO them in second person. Only what was actually said in the transcript. Empty array if nothing was said."),
  coach_learned: z.array(z.string()).describe("What the leader said they learned since the last 1-1, including from the team member, one short sentence each, in the leader's first person ('I ...'). Only what was actually said. Empty array if nothing was said."),
  learn_together: z.string().describe("The ONE thing both agreed to learn together before the next 1-1, one sentence. Empty string if none was named; never invent one."),
  try_before_next: z.string().describe("The ONE new thing the team member will try before the next 1-1, one concrete sentence the next 1-1 can ask about ('Pair with the client's QA lead on one release'). Empty string if none was named; never invent one."),
});
export type LearningNotes = z.infer<typeof learningNotesOutput>;

type LearningLabels = { heading: string; member: string; coach: string; together: string; tryNext: string };

// The shared recap is written to the member in second person and in the
// coach's voice, so "you" is the member and "I" the coach. The Vietnamese uses
// "bạn" and "mình", the neutral pair that reads right whatever the two people's
// ages and roles.
export const LEARNING_LABELS: Record<RecapLanguage, LearningLabels> = {
  en: {
    heading: "What we learned",
    member: "What you learned",
    coach: "What I learned",
    together: "One thing to learn together",
    tryNext: "One thing to try before our next 1-1",
  },
  vi: {
    heading: "Những điều chúng ta học được",
    member: "Bạn học được",
    coach: "Mình học được",
    together: "Một điều cùng học",
    tryNext: "Một điều thử trước buổi 1-1 tới",
  },
};

// A model line may arrive with its own bullet or numbering, which the section
// adds itself; a line longer than the cap is clipped rather than dropped.
function cleanLine(s: string): string {
  const line = s.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, "").replace(/\s+/g, " ").trim();
  return line.length > MAX_LEARNING_CHARS ? `${line.slice(0, MAX_LEARNING_CHARS - 1).trimEnd()}…` : line;
}

function cleanList(items: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of items) {
    const line = cleanLine(raw);
    const key = line.toLowerCase();
    if (!line || seen.has(key)) continue;
    seen.add(key);
    out.push(line);
    if (out.length === MAX_LEARNED_ITEMS) break;
  }
  return out;
}

/** The notes as they will be rendered: trimmed, de-duplicated, capped. */
export function shapeLearning(raw: LearningNotes): LearningNotes {
  return {
    member_learned: cleanList(raw.member_learned),
    coach_learned: cleanList(raw.coach_learned),
    learn_together: cleanLine(raw.learn_together),
    try_before_next: cleanLine(raw.try_before_next),
  };
}

/**
 * The language the section's headings are written in: the coach's pinned
 * language wins, as it does for the recap itself; otherwise the language the
 * model reports it wrote the shared recap in.
 */
export function learningLanguage(pinned: RecapLanguage | null, reported: RecapLanguage): RecapLanguage {
  return pinned ?? reported;
}

/**
 * The "What we learned" section, or "" when the 1-1 named nothing learned and
 * nothing to try. A part with no content is left out rather than shown empty.
 */
export function learningSection(raw: LearningNotes, lang: RecapLanguage): string {
  const notes = shapeLearning(raw);
  const l = LEARNING_LABELS[lang];
  const parts: string[] = [];
  const list = (label: string, items: string[]) => {
    if (items.length > 0) parts.push(`**${label}**\n${items.map((i) => `- ${i}`).join("\n")}`);
  };
  list(l.member, notes.member_learned);
  list(l.coach, notes.coach_learned);
  if (notes.learn_together) parts.push(`**${l.together}:** ${notes.learn_together}`);
  if (notes.try_before_next) parts.push(`**${l.tryNext}:** ${notes.try_before_next}`);
  if (parts.length === 0) return "";
  return `## ${l.heading}\n\n${parts.join("\n\n")}`;
}

/** The shared recap with the learning section last, where every 1-1 ends. */
export function withLearningSection(shared: string, notes: LearningNotes, lang: RecapLanguage): string {
  const section = learningSection(notes, lang);
  return section ? `${shared.trimEnd()}\n\n${section}` : shared;
}
