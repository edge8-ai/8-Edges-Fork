import { describe, expect, it } from "vitest";
import { isKeptMedia, mediaAddress, partOf } from "./media";

describe("where a course's media is", () => {
  it("knows the connector's narration by its name, and nothing else", () => {
    expect(isKeptMedia("voice-kr-intro-0123456789ab.mp3")).toBe(true);
    expect(isKeptMedia("voice-intro-0123456789ab.mp3")).toBe(true);
    // Made by hand, a mark too short, another kind of file, a path.
    for (const name of ["film-kr-intro.mp3", "voice-kr-intro-0123.mp3", "voice-kr-intro-0123456789ab.mp4", "voice-kr-intro.mp3", "../voice-a-0123456789ab.mp3", "voice-A-0123456789ab.mp3"]) expect(isKeptMedia(name)).toBe(false);
  });

  it("plays kept narration from the connector's route and everything else from the course's folder", () => {
    expect(mediaAddress("kite-repair", "voice-kr-intro-0123456789ab.mp3")).toBe("/api/academy/media/kite-repair/voice-kr-intro-0123456789ab.mp3");
    expect(mediaAddress("kite-repair", "film-kr-intro.mp3")).toBe("/academy/kite-repair/film-kr-intro.mp3");
    expect(mediaAddress("flying-a-kite", "walkthrough.mp4")).toBe("/academy/flying-a-kite/walkthrough.mp4");
  });
});

describe("the part of a file a browser asks for", () => {
  it("reads a first and last byte, an open end, and a count from the end", () => {
    expect(partOf("bytes=0-1", 1000)).toEqual({ first: 0, last: 1 });
    expect(partOf("bytes=500-", 1000)).toEqual({ first: 500, last: 999 });
    expect(partOf("bytes=-200", 1000)).toEqual({ first: 800, last: 999 });
    expect(partOf("bytes=900-5000", 1000)).toEqual({ first: 900, last: 999 });
    expect(partOf("bytes=-5000", 1000)).toEqual({ first: 0, last: 999 });
  });

  it("is nothing for a part the file does not have, or a header it cannot read", () => {
    for (const range of ["bytes=1000-", "bytes=5-2", "bytes=-", "bytes=0-1,5-9", "items=0-1", ""]) expect(partOf(range, 1000)).toBeNull();
  });
});
