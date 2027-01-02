import { beforeEach, describe, expect, it, vi } from "vitest";

// The client's name is written into the model's system prompt. It is the
// actor's given name, never actorDisplayName's email fallback; with no given
// name the sentence is left out (S.16.26).

let actor: { greeting: string | null; displayName: string } | null = null;
const systems: string[] = [];
const sent: unknown[] = [];
vi.mock("@/kernel/identity/portal-auth", () => ({ getPortalActor: async () => ({ actor }) }));
vi.mock("@/kernel/ai/models", () => ({ modelFor: () => "claude-test-model", siteModelFor: () => "claude-test-model", hostFor: () => null, fallbackFor: () => null }));
vi.mock("@/kernel/ai/response", () => ({ logAiUsage: vi.fn() }));
vi.mock("@/kernel/ai/client", () => ({
  anthropicIfConfigured: () => ({
    messages: {
      stream: (args: { system: { text: string }[]; messages: unknown[] }) => {
        sent.push(args.messages);
        systems.push(args.system[0].text);
        return { on: () => undefined, finalMessage: async () => Promise.reject(new Error("stop after the prompt")) };
      },
    },
  }),
}));

import { POST } from "./route";

async function ask(messages: unknown[] = [{ role: "user", content: "Plan my program" }]) {
  const req = new Request("https://edge8.test/api/portal/program-plan", {
    method: "POST",
    body: JSON.stringify({ messages }),
  });
  const res = await POST(req as never);
  await res.text();
  return systems[0];
}

beforeEach(() => {
  systems.length = 0;
  sent.length = 0;
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("the program-plan prompt", () => {
  it("names the client by their given name", async () => {
    actor = { greeting: "Lan", displayName: "Trần Thị Lan" };
    expect(await ask()).toContain("The user's name is Lan.");
  });

  it("never names them by their email, and says nothing when there is no given name", async () => {
    actor = { greeting: null, displayName: "lan@client.test" };
    const system = await ask();
    expect(system).not.toContain("lan@client.test");
    expect(system).not.toContain("The user's name is");
  });
});

describe("the program-plan history", () => {
  // The prompt carries today's date, so a block from yesterday no longer
  // matches what came before it and Sonnet 5.6 would answer 400 (I2.324.5).
  it("goes back without the thinking earlier answers left in it", async () => {
    actor = { greeting: "Lan", displayName: "Lan" };
    await ask([
      { role: "user", content: "Plan my program" },
      { role: "assistant", content: [{ type: "thinking", thinking: "", signature: "s" }, { type: "text", text: "What do you sell?" }] },
      { role: "user", content: "Coffee" },
    ]);
    expect(JSON.stringify(sent[0])).toContain("What do you sell?");
    expect(JSON.stringify(sent[0])).not.toContain('"thinking"');
  });
});
