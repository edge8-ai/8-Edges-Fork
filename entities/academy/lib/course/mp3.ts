// Reading and joining MP3 files, with nothing installed: ./narrate.ts gets one
// MP3 for each card of a film and joins them into one narration, and needs to
// know how long each one runs to say when each card starts.
//
// An MP3 is a run of frames, each with a 4-byte header that gives its length
// and how many samples it holds. Tags (ID3 at the start, TAG at the end) and
// the first frame's Xing/Info summary describe the file as a whole, so they are
// taken off each piece before joining: the summary of the first piece would
// otherwise tell a player the whole narration is as short as that piece.

const BITRATES = {
  // kbit/s by bitrate index, for Layer III
  1: [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320],
  2: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
};
const RATES: Record<number, readonly number[]> = { 1: [44100, 48000, 32000], 2: [22050, 24000, 16000], 2.5: [11025, 12000, 8000] };

/** The frame starting at `i`, or null when there is no Layer III frame there. */
function frameAt(b: Uint8Array, i: number): { length: number; samples: number; rate: number } | null {
  if (i + 4 > b.length || b[i] !== 0xff || (b[i + 1] & 0xe0) !== 0xe0) return null;
  const v = (b[i + 1] >> 3) & 3; // 0: MPEG 2.5, 2: MPEG 2, 3: MPEG 1
  const layer = (b[i + 1] >> 1) & 3; // 1: Layer III
  if (v === 1 || layer !== 1) return null;
  const version = v === 3 ? 1 : v === 2 ? 2 : 2.5;
  const kbps = BITRATES[version === 1 ? 1 : 2][(b[i + 2] >> 4) & 15];
  const rate = RATES[version][(b[i + 2] >> 2) & 3];
  if (!kbps || !rate) return null;
  const padding = (b[i + 2] >> 1) & 1;
  const samples = version === 1 ? 1152 : 576;
  const length = Math.floor(((samples / 8) * kbps * 1000) / rate) + padding;
  return { length, samples, rate };
}

/** Where the audio frames start: after an ID3v2 tag, if there is one. */
function audioStart(b: Uint8Array): number {
  if (b.length >= 10 && b[0] === 0x49 && b[1] === 0x44 && b[2] === 0x33) {
    const size = ((b[6] & 0x7f) << 21) | ((b[7] & 0x7f) << 14) | ((b[8] & 0x7f) << 7) | (b[9] & 0x7f);
    return 10 + size + (b[5] & 0x10 ? 10 : 0);
  }
  return 0;
}

/** Whether a frame is the Xing/Info summary of the file, not sound. */
function isSummary(b: Uint8Array, i: number, length: number): boolean {
  const frame = b.subarray(i, i + length);
  const text = Buffer.from(frame).toString("latin1");
  return text.includes("Xing") || text.includes("Info") || text.includes("VBRI");
}

/** The sound frames of an MP3, without its tags or summary frame, and how long they run in seconds. */
export function readMp3(b: Uint8Array): { frames: Uint8Array; seconds: number } {
  let i = audioStart(b);
  // Find the first frame: some encoders leave a little padding before it.
  while (i < b.length && !frameAt(b, i)) i++;
  let first = true;
  let seconds = 0;
  const keep: [number, number][] = [];
  while (i < b.length) {
    const f = frameAt(b, i);
    if (!f || i + f.length > b.length) break;
    if (!(first && isSummary(b, i, f.length))) {
      keep.push([i, i + f.length]);
      seconds += f.samples / f.rate;
    }
    first = false;
    i += f.length;
  }
  if (keep.length === 0) throw new Error("no MP3 sound frames found");
  const out = new Uint8Array(keep.reduce((n, [a, z]) => n + z - a, 0));
  let o = 0;
  for (const [a, z] of keep) {
    out.set(b.subarray(a, z), o);
    o += z - a;
  }
  return { frames: out, seconds };
}

/** Joins MP3 pieces into one, in order, and says when each piece starts. */
export function joinMp3(pieces: Uint8Array[]): { mp3: Uint8Array; starts: number[]; duration: number } {
  const read = pieces.map(readMp3);
  const starts: number[] = [];
  let t = 0;
  for (const r of read) {
    starts.push(Math.round(t * 100) / 100);
    t += r.seconds;
  }
  const mp3 = new Uint8Array(read.reduce((n, r) => n + r.frames.length, 0));
  let o = 0;
  for (const r of read) {
    mp3.set(r.frames, o);
    o += r.frames.length;
  }
  return { mp3, starts, duration: Math.round(t * 100) / 100 };
}
