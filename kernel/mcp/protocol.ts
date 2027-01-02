// Server-only. The Model Context Protocol as this app's connectors speak it:
// Streamable HTTP, stateless, one JSON answer per POST.
//
// A connector serves tools and nothing else, so the part of the protocol it
// needs is small: initialize, ping, tools/list and tools/call, plus
// notifications it acknowledges. It is written here rather than taken from the
// SDK, which would be a dependency of the public fork's package.json for the
// sake of these five messages. Spec: https://modelcontextprotocol.io/specification.
//
// Moved here from entities/mcp when a second connector arrived (I2.319). What a
// connector is called, what it tells the AI and what it says when a tool fails
// are its own, handed in as an McpServer; who is calling and which tools they
// get is settled by its route before any of this runs.
import type { z } from "zod";

/** The protocol revisions this server answers in; a client asking for one gets it back. */
const PROTOCOL_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"] as const;

export type McpTool = {
  name: string;
  title: string;
  description: string;
  /** Whether the tool only reads (MCP's readOnlyHint). */
  readOnly: boolean;
  /** Whether it throws something away (destructiveHint). False when unset. */
  destructive?: boolean;
  /** Whether it reaches a service outside the app (openWorldHint). False when unset. */
  openWorld?: boolean;
  /** Validates the call's arguments; its JSON Schema is `inputJsonSchema`. */
  input: z.ZodType<Record<string, unknown>>;
  inputJsonSchema: Record<string, unknown>;
  run: (input: Record<string, unknown>) => Promise<unknown>;
};

export type McpServer = {
  info: { name: string; title: string; version: string };
  /** What the client's AI is told about the connector before it calls anything. */
  instructions: string;
  /** What a call answers when its tool threw. The error itself goes to the log. */
  failed: string;
  tools: readonly McpTool[];
};

/** An answer already in words, sent as it is. Anything else a tool returns is sent as JSON. */
export class McpText {
  constructor(
    readonly text: string,
    readonly isError = false,
  ) {}
}

type Id = string | number;
type Message = { jsonrpc?: unknown; id?: unknown; method?: unknown; params?: unknown };

const isId = (v: unknown): v is Id => typeof v === "string" || typeof v === "number";

const answer = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const result = (id: Id, value: unknown) => answer({ jsonrpc: "2.0", id, result: value });
const failure = (id: Id | null, code: number, message: string, status = 200) =>
  answer({ jsonrpc: "2.0", id, error: { code, message } }, status);

/** A tool's answer as MCP text content. */
const textResult = (body: unknown, isError = false) =>
  body instanceof McpText
    ? { content: [{ type: "text", text: body.text }], isError: body.isError }
    : { content: [{ type: "text", text: JSON.stringify(body) }], isError };

/** One tools/call, for a connector that keeps a log of them. */
export type McpCallSeen = {
  /** The name the app asked for, as sent; the route decides whether it names a real tool. */
  name: unknown;
  /** Whether the caller was handed a tool of that name. */
  handed: boolean;
  input: unknown;
  output: unknown;
  outcome: "ok" | "refused" | "invalid" | "error";
  latencyMs: number;
};

const refusedItself = (v: unknown) =>
  v instanceof McpText ? v.isError : !!v && typeof v === "object" && !Array.isArray(v) && "error" in v;

async function callTool(server: McpServer, params: unknown, seen: (call: Omit<McpCallSeen, "latencyMs">) => void) {
  const p = (params ?? {}) as { name?: unknown; arguments?: unknown };
  // A tool the caller was not handed is unknown to them, exactly as if it did not exist.
  const tool = server.tools.find((t) => t.name === p.name);
  if (!tool) {
    seen({ name: p.name, handed: false, input: p.arguments, output: null, outcome: "refused" });
    return { error: { code: -32602, message: `Unknown tool: ${String(p.name)}` } };
  }
  const parsed = tool.input.safeParse(p.arguments ?? {});
  if (!parsed.success) {
    seen({ name: tool.name, handed: true, input: p.arguments, output: null, outcome: "invalid" });
    return { value: textResult({ error: `Invalid arguments: ${parsed.error.issues.map((i) => i.message).join("; ")}` }, true) };
  }
  try {
    const output = await tool.run(parsed.data);
    // A tool that answers { error } refused the input on its own rules (dates
    // the wrong way round, a record that is not the person's).
    seen({ name: tool.name, handed: true, input: parsed.data, output, outcome: refusedItself(output) ? "invalid" : "ok" });
    return { value: textResult(output) };
  } catch (err) {
    // A failed read is said as a failure, never as an empty answer.
    console.error(`[${server.info.name}] ${tool.name}:`, err instanceof Error ? err.message : err);
    seen({ name: tool.name, handed: true, input: parsed.data, output: null, outcome: "error" });
    return { value: textResult({ error: server.failed }, true) };
  }
}

/**
 * Answers one MCP POST for a caller already resolved, with the tools in
 * `server`. `onToolCall` hears every tools/call, refusals included, before the
 * answer leaves, so a call log is written while the function is still running.
 */
export async function answerMcp(request: Request, server: McpServer, onToolCall?: (call: McpCallSeen) => Promise<void>): Promise<Response> {
  let message: Message;
  try {
    message = (await request.json()) as Message;
  } catch {
    return failure(null, -32700, "Parse error", 400);
  }
  if (!message || typeof message !== "object" || Array.isArray(message) || message.jsonrpc !== "2.0" || typeof message.method !== "string") {
    return failure(null, -32600, "Invalid request: one JSON-RPC 2.0 message per POST", 400);
  }
  // A notification (no id): acknowledged, never answered, so it can never run a tool.
  if (!isId(message.id)) return new Response(null, { status: 202 });
  const { id, method, params } = message as { id: Id; method: string; params?: unknown };

  switch (method) {
    case "initialize": {
      const asked = (params as { protocolVersion?: unknown } | undefined)?.protocolVersion;
      const protocolVersion = PROTOCOL_VERSIONS.find((v) => v === asked) ?? PROTOCOL_VERSIONS[0];
      return result(id, { protocolVersion, capabilities: { tools: { listChanged: false } }, serverInfo: server.info, instructions: server.instructions });
    }
    case "ping":
      return result(id, {});
    case "tools/list":
      return result(id, {
        tools: server.tools.map((t) => ({
          name: t.name,
          title: t.title,
          description: t.description,
          inputSchema: t.inputJsonSchema,
          annotations: { readOnlyHint: t.readOnly, destructiveHint: t.destructive ?? false, openWorldHint: t.openWorld ?? false },
        })),
      });
    case "tools/call": {
      const started = Date.now();
      let call: Omit<McpCallSeen, "latencyMs"> | null = null;
      const outcome = await callTool(server, params, (c) => (call = c));
      if (call && onToolCall) await onToolCall({ ...(call as Omit<McpCallSeen, "latencyMs">), latencyMs: Date.now() - started });
      return "error" in outcome && outcome.error ? failure(id, outcome.error.code, outcome.error.message) : result(id, outcome.value);
    }
    default:
      return failure(id, -32601, `Method not found: ${method}`);
  }
}
