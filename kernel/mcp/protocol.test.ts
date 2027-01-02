// The parts of the protocol a connector chooses for itself (I2.319). The
// messages themselves are held to account through each connector's own route
// (entities/mcp/api/mcp/route.test.ts, entities/academy/api/academy/mcp).
import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { answerMcp, McpText, type McpCallSeen, type McpServer, type McpTool } from "./protocol";

const tool = (over: Partial<McpTool>): McpTool => ({
  name: "look",
  title: "Look",
  description: "Looks.",
  readOnly: true,
  input: z.object({}).passthrough(),
  inputJsonSchema: { type: "object", properties: {} },
  run: async () => ({ seen: 1 }),
  ...over,
});
const server = (...tools: McpTool[]): McpServer => ({ info: { name: "sample", title: "Sample", version: "2" }, instructions: "Be kind.", failed: "That did not work here.", tools });
const ask = async (s: McpServer, method: string, params: unknown = {}, onToolCall?: (call: McpCallSeen) => Promise<void>) => {
  const res = await answerMcp(new Request("https://app.example.test/mcp", { method: "POST", body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) }), s, onToolCall);
  return (await res.json()).result;
};

afterEach(() => vi.restoreAllMocks());

describe("a connector's own words", () => {
  it("introduces itself by the name and instructions it was given", async () => {
    expect(await ask(server(), "initialize", { protocolVersion: "2025-06-18" })).toMatchObject({ protocolVersion: "2025-06-18", serverInfo: { name: "sample", title: "Sample", version: "2" }, instructions: "Be kind." });
  });

  it("says a tool failed in its own words, and never what the error was", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const failing = tool({ run: async () => { throw new Error("password authentication failed"); } });
    const answer = await ask(server(failing), "tools/call", { name: "look" });
    expect(answer).toEqual({ content: [{ type: "text", text: JSON.stringify({ error: "That did not work here." }) }], isError: true });
    expect(log).toHaveBeenCalledWith("[sample] look:", "password authentication failed");
  });
});

describe("a tool's hints and answers", () => {
  it("marks a tool that throws something away, and one that reaches outside, only when it says so", async () => {
    const { tools } = await ask(server(tool({}), tool({ name: "drop", readOnly: false, destructive: true }), tool({ name: "call", readOnly: false, openWorld: true })), "tools/list");
    expect(tools.map((t: { annotations: unknown }) => t.annotations)).toEqual([
      { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
      { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
      { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
    ]);
  });

  it("sends an answer in words as it is, and a refusal in words as an error", async () => {
    const seen: string[] = [];
    const heard = async (c: McpCallSeen) => void seen.push(c.outcome);
    expect(await ask(server(tool({ run: async () => new McpText("# A guide") })), "tools/call", { name: "look" }, heard)).toEqual({ content: [{ type: "text", text: "# A guide" }], isError: false });
    expect(await ask(server(tool({ run: async () => new McpText("Not yet.", true) })), "tools/call", { name: "look" }, heard)).toEqual({ content: [{ type: "text", text: "Not yet." }], isError: true });
    expect(await ask(server(tool({})), "tools/call", { name: "look" }, heard)).toEqual({ content: [{ type: "text", text: '{"seen":1}' }], isError: false });
    expect(seen).toEqual(["ok", "invalid", "ok"]);
  });
});
