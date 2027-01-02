// An MCP client small enough for a test: the messages an AI client sends, handed
// straight to the route, without a network. What an answer must look like on the
// wire is kernel/mcp/protocol.test.ts's to check.

type Post = (request: Request) => Promise<Response>;
type Listed = { name: string; annotations: { readOnlyHint: boolean; destructiveHint: boolean; openWorldHint: boolean } };

/** Connect as someone signed in. `headers` are what the host adds to every request. */
export async function connectTo(post: Post, url: string, headers: Record<string, string> = {}) {
  let id = 0;
  const ask = async <T>(method: string, params?: unknown): Promise<T> => {
    const response = await post(
      new Request(url, { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer good", ...headers }, body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params }) }),
    );
    const answer = (await response.json()) as { result?: T; error?: { message: string } };
    if (answer.error) throw new Error(answer.error.message);
    return answer.result as T;
  };
  const hello = await ask<{ serverInfo: { name: string }; instructions: string }>("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "connector-test", version: "0" } });
  return {
    name: hello.serverInfo.name,
    instructions: hello.instructions,
    tools: async () => (await ask<{ tools: Listed[] }>("tools/list")).tools,
    async call(name: string, args: Record<string, unknown> = {}) {
      const result = await ask<{ isError?: boolean; content: { text: string }[] }>("tools/call", { name, arguments: args });
      return { isError: result.isError === true, text: result.content[0].text, json: () => JSON.parse(result.content[0].text) };
    },
  };
}

export type TestClient = Awaited<ReturnType<typeof connectTo>>;
