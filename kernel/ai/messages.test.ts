import type Anthropic from "@anthropic-ai/sdk";
import { describe, expect, it } from "vitest";
import { withoutThinking } from "@/kernel/ai/messages";

const thinking = { type: "thinking", thinking: "", signature: "s" } as Anthropic.ThinkingBlockParam;
const redacted = { type: "redacted_thinking", data: "x" } as Anthropic.RedactedThinkingBlockParam;
const text = { type: "text", text: "hello" } as Anthropic.TextBlockParam;

describe("withoutThinking", () => {
  it("drops both kinds of thinking block and keeps everything else in order", () => {
    const use = { type: "tool_use", id: "t1", name: "q", input: {} } as Anthropic.ToolUseBlockParam;
    const result: Anthropic.MessageParam = { role: "user", content: [{ type: "tool_result", tool_use_id: "t1", content: "1" }] };
    expect(
      withoutThinking([{ role: "user", content: "hi" }, { role: "assistant", content: [thinking, redacted, text, use] }, result]),
    ).toEqual([{ role: "user", content: "hi" }, { role: "assistant", content: [text, use] }, result]);
  });

  it("drops a turn that was only thinking, because the API refuses an empty message", () => {
    expect(
      withoutThinking([{ role: "user", content: "a" }, { role: "assistant", content: [thinking] }, { role: "user", content: "b" }]),
    ).toEqual([{ role: "user", content: "a" }, { role: "user", content: "b" }]);
  });

  it("leaves the caller's messages as they were", () => {
    const messages: Anthropic.MessageParam[] = [{ role: "assistant", content: [thinking, text] }];
    withoutThinking(messages);
    expect(messages[0].content).toHaveLength(2);
  });
});
