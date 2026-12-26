import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const log = vi.hoisted(() => ({ rows: [] as Record<string, unknown>[] }));
vi.mock("@/kernel/data/supabase", () => ({
  companyOs: { from: () => ({ insert: async (row: Record<string, unknown>) => (log.rows.push(row), { error: null }) }) },
}));

import { speakThrough } from "./voice-service";

// The call log is written only where a database is configured.
beforeEach(() => {
  log.rows.length = 0;
  vi.stubEnv("SUPABASE_URL", "http://database.test");
});
afterEach(() => vi.unstubAllEnvs());

describe("the voice service", () => {
  const answering = (status: number, body: unknown, headers: Record<string, string> = {}) => {
    const asked: { url: string; init: RequestInit }[] = [];
    const fetcher = (async (url: string, init: RequestInit) => (asked.push({ url, init }), new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers }))) as unknown as typeof fetch;
    return { asked, fetcher };
  };

  it("sends the words as they are, in the one voice, signed in the way it was told", async () => {
    const { asked, fetcher } = answering(200, { audio: Buffer.from([1, 2, 3]).toString("base64") });
    expect(await speakThrough({ token: "t0ken", method: "oidc" }, fetcher)("Check the string before you fly.")).toEqual({ mp3: new Uint8Array([1, 2, 3]) });
    expect(asked[0].url).toBe("https://ai-gateway.vercel.sh/v4/ai/speech-model");
    const headers = asked[0].init.headers as Record<string, string>;
    expect(headers.Authorization).toBe("Bearer t0ken");
    expect(headers["ai-gateway-auth-method"]).toBe("oidc");
    expect(headers["ai-model-id"]).toBe("openai/tts-1");
    expect(JSON.parse(asked[0].init.body as string)).toEqual({ text: "Check the string before you fly.", voice: "alloy", outputFormat: "mp3", language: "en" });
  });

  it("answers a line it will not read yet with how long to wait: from the header, from its words, or a minute", async () => {
    const said = { error: { message: "Rate limit exceeded for openai/tts-1 on openai: limit of 5 requests per minute reached. Retry after 12s." } };
    expect(await speakThrough({ token: "t", method: "api-key" }, answering(429, said, { "retry-after": "7" }).fetcher)("One.")).toEqual({ waitSeconds: 7 });
    expect(await speakThrough({ token: "t", method: "api-key" }, answering(429, said).fetcher)("One.")).toEqual({ waitSeconds: 12 });
    expect(await speakThrough({ token: "t", method: "api-key" }, answering(429, "slow down").fetcher)("One.")).toEqual({ waitSeconds: 60 });
  });

  it("raises anything else it refuses, and an answer with no sound", async () => {
    await expect(speakThrough({ token: "t", method: "api-key" }, answering(401, "no such key").fetcher)("One.")).rejects.toThrow("the voice service said 401: no such key");
    await expect(speakThrough({ token: "t", method: "api-key" }, answering(200, {}).fetcher)("One.")).rejects.toThrow("without any sound");
  });

  it("leaves a row in the AI call log for every line asked for, and never the words", async () => {
    await speakThrough({ token: "t", method: "api-key" }, answering(200, { audio: "AQID" }).fetcher)("Check the string before you fly.");
    await speakThrough({ token: "t", method: "api-key" }, answering(429, "slow down").fetcher)("One.");
    await expect(speakThrough({ token: "t", method: "api-key" }, answering(500, "down").fetcher)("One.")).rejects.toThrow("500");
    expect(log.rows).toMatchObject([
      { site: "academy-voice", class: "B", provider: "vercel", model: "openai/tts-1", ok: true, error_kind: null },
      { site: "academy-voice", ok: false, error_kind: "rate_limit" },
      { site: "academy-voice", ok: false, error_kind: "unknown" },
    ]);
    expect(JSON.stringify(log.rows)).not.toContain("Check the string");
  });
});
