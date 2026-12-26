import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "./route";

const kept = vi.hoisted(() => ({ store: null as unknown as ReturnType<typeof import("../../../../../lib/course/rows-in-memory").memoryStore> }));
vi.mock("../../../../../data/course-store", async () => {
  kept.store = (await import("../../../../../lib/course/rows-in-memory")).memoryStore();
  return kept.store.module;
});
// Who is signed in is the app's to say (kernel/identity/access-request.ts). Here `who.may` is what they hold; null is nobody.
const who = vi.hoisted(() => ({ may: ["academy.learn"] as string[] | null }));
vi.mock("@/kernel/identity/access-request", () => ({ getAccess: async () => (who.may ? { may: (p: string) => who.may!.includes(p) } : null) }));

const FILE = "voice-kr-intro-0123456789ab.mp3";
const SOUND = Uint8Array.from({ length: 1000 }, (_, i) => i % 251);
const ask = (slug: string, file: string, headers: Record<string, string> = {}) => GET(new Request(`http://academy.test/api/academy/media/${slug}/${file}`, { headers }), { params: Promise.resolve({ slug, file }) });
const body = async (r: Response) => new Uint8Array(await r.arrayBuffer());

beforeEach(async () => {
  who.may = ["academy.learn"];
  kept.store.reset();
  await kept.store.module.keepBytes("kite-repair", FILE, SOUND);
});

describe("playing a narration the connector made", () => {
  it("gives a learner the whole file, as sound a browser may keep", async () => {
    const r = await ask("kite-repair", FILE);
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toBe("audio/mpeg");
    expect(r.headers.get("accept-ranges")).toBe("bytes");
    expect(r.headers.get("content-length")).toBe("1000");
    expect(r.headers.get("cache-control")).toBe("private, max-age=31536000, immutable");
    expect(await body(r)).toEqual(SOUND);
  });

  it("gives the part asked for, which Safari needs before it will play", async () => {
    const probe = await ask("kite-repair", FILE, { range: "bytes=0-1" });
    expect(probe.status).toBe(206);
    expect(probe.headers.get("content-range")).toBe("bytes 0-1/1000");
    expect(await body(probe)).toEqual(SOUND.subarray(0, 2));

    const rest = await ask("kite-repair", FILE, { range: "bytes=900-" });
    expect(rest.headers.get("content-range")).toBe("bytes 900-999/1000");
    expect(rest.headers.get("content-length")).toBe("100");
    expect(await body(rest)).toEqual(SOUND.subarray(900));

    const past = await ask("kite-repair", FILE, { range: "bytes=1000-" });
    expect(past.status).toBe(416);
    expect(past.headers.get("content-range")).toBe("bytes */1000");
  });

  it("answers nobody who is not signed in, and nobody who may not learn in the Academy", async () => {
    who.may = null;
    expect((await ask("kite-repair", FILE)).status).toBe(401);
    who.may = ["surface.team"];
    expect((await ask("kite-repair", FILE)).status).toBe(401);
  });

  it("has nothing for another course, a file that is not a kept narration, or the lines kept between rounds", async () => {
    await kept.store.module.keepBytes("-lines", "0123456789abcdef0123456789abcdef.mp3", SOUND);
    await kept.store.module.keepBytes("kite-repair", "film-kr-intro.mp3", SOUND);
    for (const [slug, file] of [["flying-a-kite", FILE], ["kite-repair", "voice-kr-intro-ffffffffffff.mp3"], ["kite-repair", "film-kr-intro.mp3"], ["-lines", "0123456789abcdef0123456789abcdef.mp3"], ["..", FILE]]) expect((await ask(slug, file)).status).toBe(404);
  });
});
