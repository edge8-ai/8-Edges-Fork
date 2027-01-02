// voice_films, as an AI client calls it: the route signs in to the voice
// service, the tool does a round, and the answer says what to do next. The
// rounds themselves are held to account in lib/course/narrate.test.ts.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { connectTo, type TestClient } from "../../../lib/connector/__fixtures__/client";
import { kiteRepair } from "../../../lib/course/__fixtures__/courses";
import { isKeptMedia } from "../../../lib/course/media";
import { POST } from "./route";

const kept = vi.hoisted(() => ({ store: null as unknown as ReturnType<typeof import("../../../lib/course/rows-in-memory").memoryStore> }));
vi.mock("../../../content/courses", async () => ({ COURSE_FILES: [(await import("../../../lib/course/__fixtures__/courses")).flyingAKite] }));
vi.mock("../../../data/course-store", async () => {
  kept.store = (await import("../../../lib/course/rows-in-memory")).memoryStore();
  return kept.store.module;
});
// A round keeps twelve and a half seconds between lines. Here that wait moves a clock on and takes no time.
const time = vi.hoisted(() => ({ at: 0 }));
vi.mock("../../../lib/course/narrate", async (original) => {
  const real = await original<typeof import("../../../lib/course/narrate")>();
  const voiceFilms: typeof real.voiceFilms = (person, slug, now, options) => real.voiceFilms(person, slug, now, { ...options, clock: () => time.at, sleep: async (seconds) => void (time.at += seconds * 1000) });
  return { ...real, voiceFilms };
});
vi.mock("@/kernel/identity/bearer", () => ({
  teamCallerFromBearer: async (header: string | null) => (header === "Bearer good" ? { actor: { personId: "00000000-0000-4000-8000-000000000001", name: "Sample Admin" }, access: { may: (p: string) => p === "academy.manage" }, clientId: "test-client" } : null),
}));

const URL_ = "http://academy.test/api/academy/mcp";
const sample = () => {
  const course = { ...structuredClone(kiteRepair), slug: "sample-course", title: "Sample Course" } as Record<string, unknown> & { films: Record<string, { audio?: unknown; cards: { say: string }[] }> };
  for (const film of Object.values(course.films)) delete film.audio;
  return course;
};

/** An MP3 of so many sound frames (417 bytes each), as the voice service would send it. */
const mp3 = (frames: number) => {
  const bytes = new Uint8Array(417 * frames);
  for (let i = 0; i < frames; i++) bytes.set([0xff, 0xfb, 0x90, 0x00], i * 417);
  return Buffer.from(bytes).toString("base64");
};

/** `headers` are what the host adds to every request. */
const connect = (headers?: Record<string, string>) => connectTo(POST, URL_, headers);
const call = (client: TestClient, name: string, args?: Record<string, unknown>) => client.call(name, args);

/** The voice service, standing where the app would reach it. */
function voiceService() {
  const asked: { headers: Record<string, string>; text: string }[] = [];
  vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
    asked.push({ headers: init.headers as Record<string, string>, text: JSON.parse(init.body as string).text });
    return new Response(JSON.stringify({ audio: mp3(20) }), { status: 200 });
  });
  return asked;
}

beforeEach(() => {
  time.at = Date.parse("2026-03-09T06:00:00.000Z");
  kept.store.reset();
  vi.stubEnv("AI_GATEWAY_API_KEY", "");
  vi.stubEnv("VERCEL_OIDC_TOKEN", undefined);
  // No database, so no call-log row is sent through the stubbed fetch (kernel/ai/calls.ts).
  vi.stubEnv("SUPABASE_URL", "");
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("a draft whose films have no voice", () => {
  it("is saved with the films named, and the answer says to make their voice now, unasked", async () => {
    const client = await connect();
    const answer = (await call(client, "save_draft", { course: sample() })).json();
    expect(answer).toMatchObject({ saved: true, filmsWithoutVoice: Object.values(sample().films).map((f) => (f as unknown as { title: string }).title) });
    expect(answer.next).toContain("Call voice_films for this course now, without waiting to be asked");
    expect(answer.next).toContain("Publish only when they say to");
  });

  it("is not called silent once every film has its voice, and is again when a film's words change", async () => {
    vi.stubEnv("AI_GATEWAY_API_KEY", "sample-key");
    voiceService();
    const client = await connect();
    await call(client, "save_draft", { course: sample() });
    let voiced = (await call(client, "voice_films", { slug: "sample-course" })).json();
    for (let calls = 1; !voiced.done && calls < 20; calls++) voiced = (await call(client, "voice_films", { slug: "sample-course" })).json();
    expect(voiced.done).toBe(true);

    // A change to the words of the notes leaves every film speaking.
    const draft = (await call(client, "get_course", { slug: "sample-course", version: "draft" })).json().course;
    const quiet = (await call(client, "change_draft", { slug: "sample-course", changes: [{ part: "details", value: { line: "Another line for the course card." } }] })).json();
    expect(quiet.saved).toBe(true);
    expect(quiet.filmsWithoutVoice).toBeUndefined();
    expect(quiet.next).not.toContain("voice_films");

    // A film's words changed: its voice reads the old ones.
    const film = draft.films["kr-string"];
    const changed = { ...film, cards: [{ ...film.cards[0], say: "New words for the first card." }, ...film.cards.slice(1)] };
    const loud = (await call(client, "change_draft", { slug: "sample-course", changes: [{ part: "film", key: "kr-string", value: changed }] })).json();
    expect(loud).toMatchObject({ saved: true, filmsWithoutVoice: [film.title] });
    expect(loud.next).toContain("One film plays without a voice, or with the voice of words they no longer have");
  });
});

describe("voice_films, through an MCP client", () => {
  it("says the voice service is not set up where the app has no way to sign in to it, and asks it nothing", async () => {
    const asked = voiceService();
    const client = await connect();
    await call(client, "save_draft", { course: sample() });
    const answer = await call(client, "voice_films", { slug: "sample-course" });
    expect(answer.isError).toBe(true);
    expect(answer.json()).toMatchObject({ voiced: false, error: expect.stringContaining("not set up") });
    expect(asked).toEqual([]);
  });

  it("voices a film with the app's key over two rounds, and hands back the draft to listen to", async () => {
    vi.stubEnv("AI_GATEWAY_API_KEY", "sample-key");
    const asked = voiceService();
    const client = await connect();
    await call(client, "save_draft", { course: sample() });
    // A round starts four lines; the film has five cards.
    const first = (await call(client, "voice_films", { slug: "sample-course", films: ["kr-intro"] })).json();
    expect(first).toMatchObject({ done: false, voicedNow: [], waiting: [{ linesLeft: 1 }] });
    expect(first.next).toMatch(/its next turn is in about \d+ seconds\. Call voice_films again with the same arguments/);
    expect(first.lookThrough).toBeUndefined();
    const answer = (await call(client, "voice_films", { slug: "sample-course", films: ["kr-intro"] })).json();
    expect(answer).toMatchObject({ slug: "sample-course", done: true, alreadyVoiced: [], waiting: [], lookThrough: "http://academy.test/team/academy/sample-course/?draft=1", warnings: [] });
    expect(answer.voicedNow).toHaveLength(1);
    expect(answer.next).toContain("publish only when they say to");
    expect(asked.map((a) => a.text)).toEqual(sample().films["kr-intro"].cards.map((c) => c.say));
    expect(asked[0].headers).toMatchObject({ Authorization: "Bearer sample-key", "ai-gateway-auth-method": "api-key" });

    const draft = (await call(client, "get_course", { slug: "sample-course", version: "draft" })).json().course;
    expect(isKeptMedia(draft.films["kr-intro"].audio.file)).toBe(true);
    expect(draft.films["kr-string"].audio).toBeUndefined();
    // Nothing is live until the person says so.
    expect((await call(client, "get_course", { slug: "sample-course" })).isError).toBe(true);
  });

  it("signs in as the app itself where it is deployed and has no key", async () => {
    const asked = voiceService();
    const client = await connect({ "x-vercel-oidc-token": "the-apps-own-identity" });
    await call(client, "save_draft", { course: sample() });
    await call(client, "voice_films", { slug: "sample-course", films: ["kr-intro"] });
    expect(asked[0].headers).toMatchObject({ Authorization: "Bearer the-apps-own-identity", "ai-gateway-auth-method": "oidc" });
  });

  it("voices a whole course when it is called again until it says done", async () => {
    vi.stubEnv("AI_GATEWAY_API_KEY", "sample-key");
    const asked = voiceService();
    const client = await connect();
    await call(client, "save_draft", { course: sample() });
    let answer = (await call(client, "voice_films", { slug: "sample-course" })).json();
    let calls = 1;
    while (!answer.done && calls < 20) {
      answer = (await call(client, "voice_films", { slug: "sample-course" })).json();
      calls++;
    }
    expect(answer).toMatchObject({ done: true, waiting: [], warnings: [] });
    expect(asked).toHaveLength(Object.values(sample().films).reduce((n, f) => n + f.cards.length, 0));
    const draft = (await call(client, "get_course", { slug: "sample-course", version: "draft" })).json().course;
    for (const film of Object.values(draft.films) as { audio: { file: string } }[]) expect(isKeptMedia(film.audio.file)).toBe(true);
  });

  it("hands back a failure of the service as a refusal the person can be told", async () => {
    vi.stubEnv("AI_GATEWAY_API_KEY", "sample-key");
    vi.stubGlobal("fetch", async () => new Response("no such key", { status: 401 }));
    const client = await connect();
    await call(client, "save_draft", { course: sample() });
    const answer = await call(client, "voice_films", { slug: "sample-course" });
    expect(answer.isError).toBe(true);
    expect(answer.json()).toMatchObject({ voiced: false, error: expect.stringContaining("the voice service said 401: no such key") });
  });

  it("is marked as a tool that reaches outside the app, and changes something", async () => {
    const client = await connect();
    const tool = (await client.tools()).find((t) => t.name === "voice_films")!;
    expect(tool.annotations).toMatchObject({ readOnlyHint: false, openWorldHint: true });
  });
});
