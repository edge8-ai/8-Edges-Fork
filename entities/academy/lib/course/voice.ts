// A film's narration, made by the connector: each card's `say` is read out in
// one voice, the pieces are joined into one MP3 (./mp3.ts), and the film is
// told when each card's words start, so a course made in a conversation need
// not wait for a developer to give it a voice.
//
// Only the words already in the course are read: nothing is written here.
// This file has the names and the voice; ./voice-service.ts asks the service,
// and ./narrate.ts does the work.
import { createHash } from "node:crypto";
import { isKeptMedia } from "./media";
import type { CourseData, FilmData } from "./schema";

/** The one voice every film speaks in. A narration's name carries it, so changing it here makes every film's narration out of date. */
export const VOICE = { model: "openai/tts-1", voice: "alloy" } as const;

/** Where the lines already read are kept, beside the courses' folders. Not a slug, so no course can take it. */
export const LINES_FOLDER = "-lines";

/** The longest line read out. A card's words are a sentence or two; anything longer is a mistake that would cost money. */
export const LONGEST_LINE = 500;

const mark = (parts: unknown[], length: number) => createHash("sha256").update(JSON.stringify(parts)).digest("hex").slice(0, length);

/** The file a line is kept in once read: the same words in the same voice are never paid for twice. */
export const lineFile = (say: string): string => `${mark([VOICE.model, VOICE.voice, say], 32)}.mp3`;

/** The name of a film's narration: it carries a mark of the words it reads, in the voice it reads them. */
export const voiceFile = (id: string, film: Pick<FilmData, "cards">): string => `voice-${id}-${mark([VOICE.model, VOICE.voice, ...film.cards.map((c) => c.say)], 12)}.mp3`;

/**
 * Whether a film's narration reads other words than its cards now have. The
 * connector's own narration says so by its name. One made by hand does not, so
 * it is held against the published film: the same file with other words is
 * out of date.
 */
export function voiceIsOld(id: string, film: FilmData, published?: FilmData): boolean {
  if (!film.audio) return false;
  if (isKeptMedia(film.audio.file)) return film.audio.file !== voiceFile(id, film);
  if (published?.audio?.file !== film.audio.file) return false;
  return JSON.stringify(published.cards.map((c) => c.say)) !== JSON.stringify(film.cards.map((c) => c.say));
}

/** The films of a course whose narration is out of date, by id. */
export const oldVoices = (course: CourseData, published: CourseData | null): string[] =>
  Object.entries(course.films ?? {})
    .filter(([id, film]) => voiceIsOld(id, film, published?.films?.[id]))
    .map(([id]) => id);

/** One line read out, or how many seconds to wait before the service will read another. */
export type Spoken = { mp3: Uint8Array } | { waitSeconds: number };
export type Speak = (say: string) => Promise<Spoken>;
