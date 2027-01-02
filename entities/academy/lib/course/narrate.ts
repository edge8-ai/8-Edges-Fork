// A round of narration: give a course's films their voice, as far as the voice
// service allows in one go, and keep the result in the course's draft. The
// names and the voice are in ./voice.ts, the service in ./voice-service.ts.
//
// The service lets through five lines a minute, and a film has about six, so
// the work is done in rounds of under a minute. Every line that has been read
// is kept (../../data/course-store.ts), and a round picks up where the last one stopped: the
// caller is told how much is left, and calls again.
//
// The service does not say how many lines it has left, and a line it refuses
// makes it refuse for longer (asked again at the moment it named, it refused
// again). So a round never asks for a line the
// limit could refuse. Lines are asked for one at a time, twelve and a half
// seconds apart, which is inside five a minute however the minute is counted,
// and a round stops starting lines after forty seconds;
// when the last one was asked for is written down beside the kept lines, so
// rounds keep that step between them, whoever calls. A round called early
// waits for its turn and then reads what it can, so every call gets somewhere.
import { keepBytes, keptBytes } from "../../data/course-store";
import { changeDraft, getCourseRow, type Change, type DraftResult } from "./catalog";
import { joinMp3 } from "./mp3";
import type { FilmData } from "./schema";
import { lineFile, LINES_FOLDER, LONGEST_LINE, voiceFile, voiceIsOld, type Speak } from "./voice";

/** What the voice service allows: Vercel AI Gateway's limit for this voice, for every caller of the app together. */
export const LINES_A_MINUTE = 5;
/** The step between two lines: a little over a fifth of a minute. */
export const SECONDS_A_LINE = 12.5;
/** How many kept lines are fetched together. */
const AT_ONCE = 8;
/** Where the time of the last line asked for is written down, among the kept lines. */
export const PACE_FILE = "pace.json";

/** When a line was last asked for, and until when the service has said to stay away (milliseconds). */
type Pace = { asked?: number; awayUntil?: number };

async function readPace(): Promise<Pace> {
  const bytes = await keptBytes(LINES_FOLDER, PACE_FILE);
  if (!bytes) return {};
  try {
    const kept = JSON.parse(Buffer.from(bytes).toString("utf8")) as Record<string, unknown>;
    return { asked: typeof kept.asked === "number" ? kept.asked : undefined, awayUntil: typeof kept.awayUntil === "number" ? kept.awayUntil : undefined };
  } catch {
    // A record that cannot be read is no record: the worst that follows is one refused line, which sets it right.
    return {};
  }
}

const keepPace = (pace: Pace) => keepBytes(LINES_FOLDER, PACE_FILE, new Uint8Array(Buffer.from(JSON.stringify(pace))));

/** How long, in milliseconds, before another line may be asked for. 0 is now. */
export const turnIn = (pace: Pace, now: number): number => Math.max((pace.asked ?? -Infinity) + SECONDS_A_LINE * 1000 - now, (pace.awayUntil ?? 0) - now, 0);

export type FilmVoice = {
  id: string;
  title: string;
  /** voiced: made in this round. already: it had a narration that reads its words. waiting: lines still to read. */
  state: "voiced" | "already" | "waiting";
  /** For a film that is waiting: how many of its lines are still to read. */
  linesLeft?: number;
};

export type VoiceRound =
  | { ok: false; problems: string[] }
  | {
      ok: true;
      films: FilmVoice[];
      /** True when every film asked for has its narration. */
      done: boolean;
      /** When not done: how many seconds before the voice service will read more. */
      waitSeconds?: number;
      /** The draft as saved with the narrations made in this round; absent when none was finished. */
      saved?: Extract<DraftResult, { ok: true }>;
    };

export type VoiceOptions = {
  speak: Speak;
  /** The films to voice, by id. Left out: every film of the course. */
  only?: string[];
  /** How long into a round a line may still be started. Many clients give a tool a minute to answer, so a round ends well inside one. */
  roundSeconds?: number;
  clock?: () => number;
  sleep?: (seconds: number) => Promise<void>;
};

/**
 * Give a course's films their narration, as far as one round goes, and keep
 * the result in the course's draft. A film that already has a narration
 * reading its words is left alone.
 */
export async function voiceFilms(personId: string, slug: string, now: Date, options: VoiceOptions): Promise<VoiceRound> {
  const { speak, only, roundSeconds = 40, clock = () => Date.now(), sleep = (s) => new Promise((r) => setTimeout(r, s * 1000)) } = options;
  const row = await getCourseRow(slug);
  const course = row?.draft ?? row?.published;
  if (!course) return { ok: false, problems: [`There is no course with the slug "${slug}".`] };
  const all = Object.entries(course.films ?? {});
  if (all.length === 0) return { ok: false, problems: ["This course has no films of its own to give a voice to."] };
  const missing = (only ?? []).filter((id) => !course.films?.[id]);
  if (missing.length > 0) return { ok: false, problems: missing.map((id) => `The course has no film "${id}". Its films are: ${all.map(([k]) => k).join(", ")}.`) };
  const asked = all.filter(([id]) => !only || only.length === 0 || only.includes(id));
  const long = asked.flatMap(([id, film]) => film.cards.flatMap((c, i) => (c.say.length > LONGEST_LINE ? [`The film "${id}", card ${i + 1}: its line is ${c.say.length} characters, too long to read aloud (${LONGEST_LINE} at most). A card says a sentence or two.`] : [])));
  if (long.length > 0) return { ok: false, problems: long };

  let stopped: number | undefined;
  const films: FilmVoice[] = [];
  const made: { id: string; audio: NonNullable<FilmData["audio"]> }[] = [];

  const current = (id: string, film: FilmData) => !!film.audio && !voiceIsOld(id, film, row?.published?.films?.[id]);
  // The lines already read are fetched before the clock matters, several at a time: one after another, a long course's kept lines would use up the round.
  const says = [...new Set(asked.filter(([id, film]) => !current(id, film)).flatMap(([, film]) => film.cards.map((c) => c.say)))];
  const had = new Map<string, Uint8Array>();
  for (let i = 0; i < says.length; i += AT_ONCE) {
    const some = says.slice(i, i + AT_ONCE);
    const found = await Promise.all(some.map((say) => keptBytes(LINES_FOLDER, lineFile(say))));
    for (const [n, mp3] of found.entries()) if (mp3) had.set(some[n], mp3);
  }

  const until = clock() + roundSeconds * 1000;
  const pace = await readPace();

  /** A line's sound: kept from before, or read now. null when its turn does not come within this round. */
  const line = async (say: string): Promise<Uint8Array | null> => {
    const kept = had.get(say) ?? null;
    // Once the round has stopped, only lines kept from before are still gathered: they cost nothing.
    if (kept || stopped !== undefined) return kept;
    const wait = turnIn(pace, clock());
    if (clock() + wait > until) {
      stopped = Math.ceil(wait / 1000);
      return null;
    }
    if (wait > 0) await sleep(wait / 1000);
    // Written down before it is asked for: a round that dies halfway must not leave the next one to overstep.
    pace.asked = clock();
    await keepPace(pace);
    const spoken = await speak(say);
    if ("mp3" in spoken) {
      await keepBytes(LINES_FOLDER, lineFile(say), spoken.mp3);
      // Two cards with the same words are read once.
      had.set(say, spoken.mp3);
      return spoken.mp3;
    }
    // Refused all the same (someone else is using the voice, or the limit changed): stay away for as long as it says, and a little more.
    stopped = Math.max(spoken.waitSeconds, 60) + 5;
    pace.awayUntil = clock() + stopped * 1000;
    await keepPace(pace);
    return null;
  };

  for (const [id, film] of asked) {
    if (current(id, film)) {
      films.push({ id, title: film.title, state: "already" });
      continue;
    }
    const pieces: Uint8Array[] = [];
    for (const card of film.cards) {
      const mp3 = await line(card.say);
      if (mp3) pieces.push(mp3);
    }
    if (pieces.length < film.cards.length) {
      films.push({ id, title: film.title, state: "waiting", linesLeft: film.cards.length - pieces.length });
      continue;
    }
    const joined = joinMp3(pieces);
    const file = voiceFile(id, film);
    await keepBytes(slug, file, joined.mp3);
    made.push({ id, audio: { file, starts: joined.starts, duration: joined.duration } });
    films.push({ id, title: film.title, state: "voiced" });
  }

  const done = films.every((f) => f.state !== "waiting");
  if (made.length === 0) return { ok: true, films, done, waitSeconds: done ? undefined : stopped };

  // The course is read again, so a narration is only given to a film that still has the words it reads.
  const fresh = await getCourseRow(slug);
  const base = fresh?.draft ?? fresh?.published;
  const changes: Change[] = made.flatMap(({ id, audio }) => {
    const film = base?.films?.[id];
    return film && voiceFile(id, film) === audio.file ? [{ part: "film" as const, key: id, value: { ...film, audio } }] : [];
  });
  if (changes.length === 0) return { ok: false, problems: ["The films' words were changed while their narration was being made. Nothing was saved: run it again."] };
  const saved = await changeDraft(personId, slug, changes, now);
  if (!saved.ok) return saved;
  return { ok: true, films, done, waitSeconds: done ? undefined : stopped, saved };
}
