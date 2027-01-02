import { beforeEach, describe, expect, it, vi } from "vitest";
import { kiteRepair } from "./__fixtures__/courses";
import { changeDraft, getCourseRow, publishDraft, reviewDraft, saveDraft } from "./catalog";
import { LINES_A_MINUTE, PACE_FILE, SECONDS_A_LINE, voiceFilms } from "./narrate";
import { readMp3 } from "./mp3";
import type { FilmData } from "./schema";
import { LINES_FOLDER, voiceFile, type Speak } from "./voice";

const kept = vi.hoisted(() => ({ store: null as unknown as ReturnType<typeof import("./rows-in-memory").memoryStore> }));
vi.mock("../../content/courses", async () => ({ COURSE_FILES: [(await import("./__fixtures__/courses")).flyingAKite] }));
// The store is a database table and a bucket; these tests are about neither, so they keep both in memory.
vi.mock("../../data/course-store", async () => {
  kept.store = (await import("./rows-in-memory")).memoryStore();
  return kept.store.module;
});

const ADMIN = "00000000-0000-4000-8000-000000000001";
const NOW = new Date("2026-03-09T06:00:00.000Z");
const SLUG = "sample-course";

/** The repair course's content under another name: four films of 5, 7, 8 and 5 cards, none with a narration. */
const sample = () => {
  const course = { ...structuredClone(kiteRepair), slug: SLUG, title: "Sample Course" } as Record<string, unknown> & { films: Record<string, FilmData> };
  for (const film of Object.values(course.films)) delete film.audio;
  return course;
};
const FILMS = Object.keys(sample().films);
const LINES = Object.values(sample().films).reduce((n, f) => n + f.cards.length, 0);

/** An MP3 of so many sound frames (MPEG 1 Layer III, 128 kbit/s, 44.1 kHz: 417 bytes and 1152 samples each). */
const mp3 = (frames: number) => {
  const bytes = new Uint8Array(417 * frames);
  for (let i = 0; i < frames; i++) bytes.set([0xff, 0xfb, 0x90, 0x00], i * 417);
  return bytes;
};

/**
 * The voice service, with a clock of its own: reading a line takes two
 * seconds, and waiting moves the clock on. It keeps the rule the real one
 * keeps: a sixth line inside a minute is refused, and so is anything for a
 * minute after a refusal. `asked` is when each line was asked for.
 */
function service() {
  const read: string[] = [];
  const asked: number[] = [];
  let refusals = 0;
  let awayUntil = 0;
  let at = Date.parse("2026-03-09T06:00:00.000Z");
  const speak: Speak = async (say) => {
    const recent = asked.filter((t) => at - t < 60_000).length;
    if (recent >= LINES_A_MINUTE || at < awayUntil) {
      refusals++;
      awayUntil = at + 60_000;
      return { waitSeconds: 60 };
    }
    asked.push(at);
    read.push(say);
    at += 2000;
    // A line's sound is as long as its words, so every film gets start times of its own.
    return { mp3: mp3(10 + say.length) };
  };
  return {
    speak,
    read,
    asked,
    refusals: () => refusals,
    clock: () => at,
    sleep: async (seconds: number) => void (at += seconds * 1000),
    /** Time passing between rounds. */
    later: (seconds: number) => void (at += seconds * 1000),
    /** The options a round takes to run on this clock. */
    on(roundSeconds?: number) {
      return { speak, clock: () => at, sleep: async (seconds: number) => void (at += seconds * 1000), ...(roundSeconds ? { roundSeconds } : {}) };
    },
  };
}
/** A round long enough to read a whole course, waits and all. */
const LONG = 3600;
const linesKept = () => [...kept.store.media().keys()].filter((k) => k.startsWith(`${LINES_FOLDER}/`) && !k.endsWith(PACE_FILE));

const draftFilms = async () => (await getCourseRow(SLUG))!.draft!.films!;

beforeEach(async () => {
  kept.store.reset();
  expect((await saveDraft(ADMIN, sample(), NOW)).ok).toBe(true);
});

describe("giving a course's films their voice", () => {
  it("reads every card's words as written, once, and gives each film its narration in the draft", async () => {
    const s = service();
    const round = await voiceFilms(ADMIN, SLUG, NOW, s.on(LONG));
    expect(round.ok && round.done).toBe(true);
    if (!round.ok) return;
    expect(round.films.map((f) => [f.id, f.state])).toEqual(FILMS.map((id) => [id, "voiced"]));
    expect(s.read).toEqual(Object.values(sample().films).flatMap((f) => f.cards.map((c) => c.say)));

    const films = await draftFilms();
    for (const id of FILMS) {
      const { audio, cards } = films[id];
      expect(audio!.file).toBe(voiceFile(id, films[id]));
      // The file is kept under the course, and is the cards' lines one after another.
      const kept_ = kept.store.media().get(`${SLUG}/${audio!.file}`)!;
      expect(readMp3(kept_).seconds).toBeCloseTo(audio!.duration, 1);
      expect(audio!.starts).toHaveLength(cards.length);
      expect(audio!.starts[0]).toBe(0);
      expect(audio!.starts[1]).toBeCloseTo(((10 + cards[0].say.length) * 1152) / 44100, 1);
    }
    // Saved as any other change: a draft (here of a course never published), with what publishing would change.
    expect(round.saved!.differences).toEqual([expect.stringContaining('A new course, "Sample Course"')]);
    expect(round.saved!.warnings).toEqual([]);
    expect((await getCourseRow(SLUG))!.published).toBeNull();
  });

  it("asks for a line every twelve and a half seconds at the most, however long the round, so the service never refuses", async () => {
    const s = service();
    await voiceFilms(ADMIN, SLUG, NOW, s.on(LONG));
    expect(s.asked).toHaveLength(LINES);
    for (const [i, t] of s.asked.entries()) if (i > 0) expect(t - s.asked[i - 1]).toBeGreaterThanOrEqual(SECONDS_A_LINE * 1000);
    expect(s.refusals()).toBe(0);
  });

  it("reads what it can in a round, says when its next turn is, and picks up there without reading a line twice", async () => {
    const s = service();
    const first = await voiceFilms(ADMIN, SLUG, NOW, s.on());
    // A round starts lines for 40 seconds, so four of them (at 0, 12.5, 25 and 37.5 seconds): the first film, of five cards, is one short.
    expect(first).toMatchObject({ ok: true, done: false, waitSeconds: 11 });
    if (!first.ok) return;
    expect(first.films.map((f) => [f.state, f.linesLeft])).toEqual([["waiting", 1], ["waiting", 7], ["waiting", 8], ["waiting", 5]]);
    // Nothing is in the draft for a film that is a line short, but its lines are kept.
    expect(first.saved).toBeUndefined();
    expect(Object.values(await draftFilms()).some((f) => f.audio)).toBe(false);
    expect(linesKept()).toHaveLength(4);

    let rounds = 1;
    let last = first;
    while (last.ok && !last.done) {
      // Called again when told, or straight away: a round waits for its own turn either way, and every round gets somewhere.
      if (rounds % 2 === 1) s.later(last.waitSeconds!);
      const before = s.read.length;
      last = (await voiceFilms(ADMIN, SLUG, NOW, s.on())) as typeof first;
      expect(s.read.length).toBeGreaterThan(before);
      expect(++rounds).toBeLessThan(20);
    }
    expect(s.read).toHaveLength(LINES);
    expect(new Set(s.read).size).toBe(LINES);
    expect(s.refusals()).toBe(0);
    for (const [i, t] of s.asked.entries()) if (i > 0) expect(t - s.asked[i - 1]).toBeGreaterThanOrEqual(SECONDS_A_LINE * 1000);
    expect(Object.values(await draftFilms()).every((f) => !!f.audio)).toBe(true);
    // A film voiced in an earlier round is left alone in a later one.
    expect(last.ok && last.films[0].state).toBe("already");
  });

  it("ends inside a minute, however many lines were kept before and whenever it is called", async () => {
    const s = service();
    for (let rounds = 0; rounds < 20; rounds++) {
      const started = s.clock();
      const round = await voiceFilms(ADMIN, SLUG, NOW, s.on());
      // The last line may start at 40 seconds and takes two here: a real one takes about three.
      expect(s.clock() - started).toBeLessThanOrEqual(42_000);
      if (round.ok && round.done) return;
      // Called again at odd moments.
      s.later(rounds * 3);
    }
    throw new Error("the course was not voiced in twenty rounds");
  });

  it("reads a line once when two cards say the same words", async () => {
    const s = service();
    const twice = sample();
    twice.films[FILMS[0]].cards[1].say = twice.films[FILMS[0]].cards[0].say;
    await saveDraft(ADMIN, twice, NOW);
    await voiceFilms(ADMIN, SLUG, NOW, { ...s.on(LONG), only: [FILMS[0]] });
    expect(s.read).toHaveLength(twice.films[FILMS[0]].cards.length - 1);
    expect((await draftFilms())[FILMS[0]].audio?.starts).toHaveLength(twice.films[FILMS[0]].cards.length);
  });

  it("keeps step with a round that someone else has just run", async () => {
    const s = service();
    // A line was asked for two seconds ago, by someone voicing another course.
    await kept.store.module.keepBytes(LINES_FOLDER, PACE_FILE, new Uint8Array(Buffer.from(JSON.stringify({ asked: s.clock() - 2000 }))));
    const started = s.clock();
    await voiceFilms(ADMIN, SLUG, NOW, s.on());
    expect(s.asked[0] - started).toBe(SECONDS_A_LINE * 1000 - 2000);
  });

  it("stays away for as long as the service says, and a little more, when it refuses all the same", async () => {
    const s = service();
    // The limit is used up by something that left no record here.
    for (let i = 0; i < LINES_A_MINUTE; i++) await s.speak(`Someone else's line ${i}.`);
    s.read.length = 0;
    const refused = await voiceFilms(ADMIN, SLUG, NOW, s.on());
    expect(refused).toMatchObject({ ok: true, done: false, waitSeconds: 65 });
    expect(s.refusals()).toBe(1);
    // Asked again at once, the round does not go near the service: it would only be refused for longer.
    const again = await voiceFilms(ADMIN, SLUG, NOW, s.on());
    expect(again).toMatchObject({ ok: true, done: false, waitSeconds: 65 });
    expect(s.refusals()).toBe(1);
    s.later(65);
    const after = await voiceFilms(ADMIN, SLUG, NOW, s.on(LONG));
    expect(after.ok && after.done).toBe(true);
    expect(s.refusals()).toBe(1);
  });

  it("voices only the films asked for", async () => {
    const s = service();
    const round = await voiceFilms(ADMIN, SLUG, NOW, { ...s.on(LONG), only: [FILMS[1]] });
    expect(round.ok && round.films.map((f) => [f.id, f.state])).toEqual([[FILMS[1], "voiced"]]);
    expect(Object.values(await draftFilms()).map((f) => !!f.audio)).toEqual([false, true, false, false]);
  });

  it("makes a film's narration again when its words change, under another name, and reads only the changed line", async () => {
    const s = service();
    await voiceFilms(ADMIN, SLUG, NOW, s.on(LONG));
    const before = (await draftFilms())[FILMS[0]];
    const reworded: FilmData = { ...before, cards: before.cards.map((c, i) => (i === 1 ? { ...c, say: "These are new words." } : c)) };
    expect((await changeDraft(ADMIN, SLUG, [{ part: "film", key: FILMS[0], value: reworded }], NOW)).ok).toBe(true);

    // Until it is made again, the person is warned and publishing is refused.
    expect((await reviewDraft(SLUG))!.warnings).toEqual([expect.stringContaining(`The film "${before.title}": its words were changed after its narration was made`)]);
    expect(await publishDraft(ADMIN, SLUG, false, NOW)).toMatchObject({ ok: false, warnings: [expect.stringContaining("voice_films")] });

    s.read.length = 0;
    const round = await voiceFilms(ADMIN, SLUG, NOW, s.on(LONG));
    expect(round.ok && round.films.map((f) => f.state)).toEqual(["voiced", "already", "already", "already"]);
    expect(s.read).toEqual(["These are new words."]);
    const after = (await draftFilms())[FILMS[0]];
    expect(after.audio!.file).not.toBe(before.audio!.file);
    // The old file is still kept: a published course that names it goes on playing.
    expect(kept.store.media().has(`${SLUG}/${before.audio!.file}`)).toBe(true);
    expect((await reviewDraft(SLUG))!.warnings).toEqual([]);
    expect((await publishDraft(ADMIN, SLUG, false, NOW)).ok).toBe(true);
  });

  it("changes nothing when every film already has its narration", async () => {
    const s = service();
    await voiceFilms(ADMIN, SLUG, NOW, s.on(LONG));
    const saved = (await getCourseRow(SLUG))!.draft_at;
    s.read.length = 0;
    const again = await voiceFilms(ADMIN, SLUG, new Date("2026-03-10T00:00:00.000Z"), s.on(LONG));
    expect(again).toMatchObject({ ok: true, done: true });
    expect(again.ok && again.saved).toBeUndefined();
    expect(s.read).toEqual([]);
    expect((await getCourseRow(SLUG))!.draft_at).toBe(saved);
  });

  it("says so, and reads nothing, for a course or a film that is not there, a course with no films, or a line too long to read", async () => {
    const s = service();
    expect(await voiceFilms(ADMIN, "no-such-course", NOW, s.on(LONG))).toEqual({ ok: false, problems: ['There is no course with the slug "no-such-course".'] });
    expect(await voiceFilms(ADMIN, SLUG, NOW, { ...s.on(LONG), only: ["no-such-film"] })).toMatchObject({ ok: false, problems: [expect.stringContaining('The course has no film "no-such-film"')] });

    const first = sample().films[FILMS[0]];
    const long: FilmData = { ...first, cards: first.cards.map((c, i) => (i === 2 ? { ...c, say: "word ".repeat(120).trim() } : c)) };
    await changeDraft(ADMIN, SLUG, [{ part: "film", key: FILMS[0], value: long }], NOW);
    expect(await voiceFilms(ADMIN, SLUG, NOW, s.on(LONG))).toMatchObject({ ok: false, problems: [expect.stringContaining(`The film "${FILMS[0]}", card 3: its line is 599 characters`)] });
    expect(s.read).toEqual([]);
  });

  it("lets a failure of the service through, with the lines read before it kept", async () => {
    const s = service();
    let n = 0;
    const failing: Speak = async (say) => {
      if (++n === 3) throw new Error("the voice service said 500: down");
      return s.speak(say);
    };
    await expect(voiceFilms(ADMIN, SLUG, NOW, { ...s.on(LONG), speak: failing })).rejects.toThrow("the voice service said 500");
    expect(linesKept()).toHaveLength(2);
    expect(Object.values(await draftFilms()).some((f) => f.audio)).toBe(false);
  });
});

describe("a draft that names a narration the connector keeps", () => {
  it("is refused when no such narration is kept for the course", async () => {
    const course = sample();
    const film = course.films[FILMS[0]];
    course.films[FILMS[0]] = { ...film, audio: { file: voiceFile(FILMS[0], film), starts: film.cards.map((_, i) => i), duration: film.cards.length } };
    const result = await saveDraft(ADMIN, course, NOW);
    expect(result).toMatchObject({ ok: false, problems: [expect.stringContaining("which was never made for this course")] });
  });
});
