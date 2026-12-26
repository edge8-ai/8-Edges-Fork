// What the voice service is sent to read out: a card's words exactly as the
// course has them. It takes no instructions, so there is nothing else to send.
import { definePrompt } from "@/kernel/ai/prompts";

export const ACADEMY_VOICE_PROMPT = definePrompt("academy-voice", { user: "{{say}}" });
