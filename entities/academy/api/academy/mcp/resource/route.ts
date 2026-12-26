// The connector's OAuth protected-resource metadata (RFC 9728), served at
// /.well-known/oauth-protected-resource/api/academy/mcp through a rewrite in
// next.config.mjs: it tells an MCP client which server signs people in for
// /api/academy/mcp. Public, as the standard requires; it names no person.
import { resourceMetadata } from "@/entities/academy/lib/connector/sign-in";

export async function GET(request: Request): Promise<Response> {
  try {
    return Response.json(await resourceMetadata(new URL(request.url).origin), {
      headers: { "Cache-Control": "public, max-age=3600", "Access-Control-Allow-Origin": "*" },
    });
  } catch (err) {
    console.error("[academy] resource metadata:", err instanceof Error ? err.message : err);
    return Response.json({ error: "Sign-in is not available right now." }, { status: 503 });
  }
}
