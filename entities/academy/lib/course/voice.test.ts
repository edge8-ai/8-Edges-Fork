import { describe, expect, it } from "vitest";
import { isKeptMedia } from "./media";
import type { CourseData, FilmData } from "./schema";
import { lineFile, oldVoices, voiceFile, voiceIsOld } from "./voice";

const film = (says: string[], audio?: FilmData["audio"]): FilmData => ({ title: "A film", cards: says.map((say, i) => ({ title: `Card ${i + 1}`, say })), ...(audio ? { audio } : {}) });
const audio = (file: string) => ({ file, starts: [0, 1], duration: 2 });

describe("a narration's name", () => {
  it("is one the connector keeps, and changes with any word it reads", () => {
    const name = voiceFile("kr-intro", film(["One.", "Two."]));
    expect(isKeptMedia(name)).toBe(true);
    expect(name.startsWith("voice-kr-intro-")).toBe(true);
    expect(voiceFile("kr-intro", film(["One.", "Two."]))).toBe(name);
    expect(voiceFile("kr-intro", film(["One.", "Two!"]))).not.toBe(name);
    expect(voiceFile("kr-intro", film(["Two.", "One."]))).not.toBe(name);
  });

  it("does not change with what a card shows, only with what is said", () => {
    const a = film(["One.", "Two."]);
    const b: FilmData = { ...a, title: "Another title", cards: a.cards.map((c) => ({ ...c, title: "Shown differently", body: "A line" })) };
    expect(voiceFile("x", b)).toBe(voiceFile("x", a));
  });

  it("keeps a line under its words: the same words are the same file", () => {
    expect(lineFile("Check the string before you fly.")).toBe(lineFile("Check the string before you fly."));
    expect(lineFile("Check the string before you fly.")).not.toBe(lineFile("Check the string."));
    expect(lineFile("One.")).toMatch(/^[0-9a-f]{32}\.mp3$/);
  });
});

describe("a narration that no longer reads its film's words", () => {
  it("is told by its name when the connector made it", () => {
    const made = film(["One.", "Two."]);
    const voiced = { ...made, audio: audio(voiceFile("f", made)) };
    expect(voiceIsOld("f", voiced)).toBe(false);
    expect(voiceIsOld("f", { ...voiced, cards: film(["One.", "Three."]).cards })).toBe(true);
  });

  it("is told against the published film when it was made by hand", () => {
    const published = film(["One.", "Two."], audio("film-f.mp3"));
    expect(voiceIsOld("f", published, published)).toBe(false);
    expect(voiceIsOld("f", { ...published, cards: film(["One.", "Three."]).cards }, published)).toBe(true);
    // Another file with the new words is a new narration, not an old one; and with nothing published there is nothing to hold it against.
    expect(voiceIsOld("f", film(["One.", "Three."], audio("film-f-2.mp3")), published)).toBe(false);
    expect(voiceIsOld("f", film(["One.", "Three."], audio("film-f.mp3")))).toBe(false);
  });

  it("is never said of a film with no narration", () => {
    expect(voiceIsOld("f", film(["One.", "Two."]), film(["Other.", "Words."], audio("film-f.mp3")))).toBe(false);
  });

  it("is listed for a course by film", () => {
    const fresh = film(["One.", "Two."]);
    const course = { films: { a: { ...fresh, audio: audio(voiceFile("a", fresh)) }, b: { ...fresh, audio: audio(voiceFile("b", film(["Old.", "Words."]))) }, c: fresh } } as unknown as CourseData;
    expect(oldVoices(course, null)).toEqual(["b"]);
  });
});
