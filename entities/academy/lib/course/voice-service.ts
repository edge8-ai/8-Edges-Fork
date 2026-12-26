// The voice service as a function: Vercel's AI Gateway reads one line out. Kept
// apart from ./voice.ts, whose names and marks the catalog needs without a
// service behind them. Every line asked for goes through the app's AI gateway
// (kernel/ai/gateway.ts), so each one leaves its row in ai_calls.
import { otherProviderCall } from "@/kernel/ai/gateway";
import { fillPrompt } from "@/kernel/ai/prompts";
import type { AiDataClass } from "@/kernel/ai/routing";
import { VOICE, type Speak, type Spoken } from "./voice";
import { ACADEMY_VOICE_PROMPT } from "./voice.prompt";

// The words are a course's own lines, written to be shown to every learner. They
// are the company's, not public, and the guide keeps personal details out of them.
const COURSE_WORDS: AiDataClass = "B";

const ENDPOINT = "https://ai-gateway.vercel.sh/v4/ai/speech-model";

/** How the app signs in to the voice service: a key it was given, or its own identity where it is deployed. */
export type VoiceKey = { token: string; method: "api-key" | "oidc" };

/**
 * The voice service as a function. A line it will not read yet (too many this
 * minute) is an answer, not an error: the round waits or stops. Anything else
 * it refuses is raised, with what it said.
 */
export const speakThrough =
  (key: VoiceKey, fetcher: typeof fetch = fetch): Speak =>
  (say) =>
    otherProviderCall<Spoken>({ site: "academy-voice", dataClass: COURSE_WORDS, provider: "vercel", model: VOICE.model, prompt: ACADEMY_VOICE_PROMPT, input: say }, async () => {
      const res = await fetcher(ENDPOINT, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${key.token}`,
          "ai-gateway-auth-method": key.method,
          "ai-gateway-protocol-version": "0.0.1",
          "ai-speech-model-specification-version": "4",
          "ai-model-id": VOICE.model,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ text: fillPrompt(ACADEMY_VOICE_PROMPT.user, { say }), voice: VOICE.voice, outputFormat: "mp3", language: "en" }),
      });
      if (res.status === 429) {
        const said = await res.text();
        const seconds = Number(res.headers.get("retry-after")) || Number(/retry after (\d+)\s*s/i.exec(said)?.[1]) || 60;
        return { value: { waitSeconds: seconds }, usage: null, ok: false, errorKind: "rate_limit" };
      }
      if (!res.ok) throw new Error(`the voice service said ${res.status}: ${(await res.text()).slice(0, 300)}`);
      const body = (await res.json()) as { audio?: string };
      if (!body.audio) throw new Error("the voice service answered without any sound");
      return { value: { mp3: new Uint8Array(Buffer.from(body.audio, "base64")) }, usage: null, ok: true };
    });
