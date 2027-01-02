import { describe, expect, it } from "vitest";
import { joinMp3, readMp3 } from "./mp3";

// One frame of MPEG 1 Layer III at 128 kbit/s and 44.1 kHz: 417 bytes that hold 1152 samples.
const FRAME = 417;
const SECONDS = 1152 / 44100;
const HEADER = [0xff, 0xfb, 0x90, 0x00];

/** Sound of so many frames. Each frame carries `mark`, so a test can tell whose frame it is looking at. */
function sound(frames: number, mark = 1): Uint8Array {
  const bytes = new Uint8Array(FRAME * frames).fill(mark);
  for (let i = 0; i < frames; i++) bytes.set(HEADER, i * FRAME);
  return bytes;
}
const text = (s: string) => new TextEncoder().encode(s);
const run = (...parts: Uint8Array[]) => new Uint8Array(parts.flatMap((p) => [...p]));

/** What an encoder writes round the sound: a tag at the start, a frame that sums the file up, and a tag at the end. */
const TAG = run(text("ID3"), new Uint8Array([4, 0, 0, 0, 0, 0, 20]), new Uint8Array(20));
const summary = () => {
  const frame = sound(1, 0);
  frame.set(text("Xing"), 36);
  return frame;
};
const END = run(text("TAG"), new Uint8Array(125));

describe("readMp3", () => {
  it("measures a sound by its frames", () => {
    expect(readMp3(sound(100)).seconds).toBeCloseTo(100 * SECONDS, 6);
    expect(readMp3(sound(100)).frames).toEqual(sound(100));
  });

  it("reads MPEG 2 at 24 kHz too, whose frames are half as long", () => {
    // 64 kbit/s: 192 bytes that hold 576 samples.
    const bytes = new Uint8Array(192 * 10).fill(1);
    for (let i = 0; i < 10; i++) bytes.set([0xff, 0xf3, 0x84, 0x00], i * 192);
    expect(readMp3(bytes).seconds).toBeCloseTo((10 * 576) / 24000, 6);
  });

  it("takes off the tags and the frame that sums the file up, and measures only the sound", () => {
    const read = readMp3(run(TAG, summary(), sound(50), END));
    expect(read.seconds).toBeCloseTo(50 * SECONDS, 6);
    expect(read.frames).toEqual(sound(50));
  });

  it("refuses something that is not an MP3", () => {
    expect(() => readMp3(text("not a sound"))).toThrow("no MP3 sound frames");
  });
});

describe("joinMp3", () => {
  it("joins pieces end to end and says when each starts", () => {
    const joined = joinMp3([run(TAG, summary(), sound(40, 1)), run(TAG, summary(), sound(70, 2), END), sound(10, 3)]);
    expect(joined.mp3).toEqual(run(sound(40, 1), sound(70, 2), sound(10, 3)));
    expect(joined.starts[0]).toBe(0);
    expect(joined.starts[1]).toBeCloseTo(40 * SECONDS, 2);
    expect(joined.starts[2]).toBeCloseTo(110 * SECONDS, 2);
    expect(joined.duration).toBeCloseTo(120 * SECONDS, 2);
    // The joined file reads back as one narration of the same length.
    expect(readMp3(joined.mp3).seconds).toBeCloseTo(joined.duration, 2);
  });
});
