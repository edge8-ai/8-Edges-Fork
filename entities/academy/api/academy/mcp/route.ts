// /api/academy/mcp: the connector. An MCP server over HTTP that lets an Academy
// admin's AI read the Academy's courses, draft a course or a change to one and,
// when the person says so, publish the draft (the tools are in
// lib/connector/tools.ts).
//
// It keeps no session: every request is signed in again and answered in plain
// JSON (kernel/mcp/protocol.ts). That is all a set of tools needs, and it means
// the route runs the same on one machine or many.
//
// Who is calling is the app's to say (kernel/identity/bearer.ts): the person
// the caller's token names, with what they may do. A caller with no good token
// is told where to find the sign-in (./resource/route.ts), which is how an MCP
// client starts one.
//
// voice_films has the films' words read out by the voice service (Vercel's AI
// Gateway). The app signs in to it with a key when it was given one
// (AI_GATEWAY_API_KEY) and otherwise as itself, with the identity Vercel hands
// every request of a deployed app. With neither, the tool says it is not set up.
import { teamCallerFromBearer } from "@/kernel/identity/bearer";
import { answerMcp } from "@/kernel/mcp/protocol";
import { RESOURCE_METADATA_PATH } from "@/entities/academy/lib/connector/sign-in";
import { connectorTools, SERVER_INSTRUCTIONS } from "@/entities/academy/lib/connector/tools";
import { speakThrough, type VoiceKey } from "@/entities/academy/lib/course/voice-service";

const SERVER_INFO = { name: "academy", title: "Academy", version: "1.0.0" };
const FAILED = "That failed on the app's side. Read the course again to see what was kept before trying once more.";

/** A refusal in the shape an MCP client reads: a JSON-RPC error with no request to answer. */
function refuse(status: number, message: string, headers: Record<string, string> = {}): Response {
  return Response.json({ jsonrpc: "2.0", error: { code: -32000, message }, id: null }, { status, headers });
}

/** How this request may sign in to the voice service, or null when it cannot. */
function voiceKey(request: Request): VoiceKey | null {
  if (process.env.AI_GATEWAY_API_KEY) return { token: process.env.AI_GATEWAY_API_KEY, method: "api-key" };
  const own = request.headers.get("x-vercel-oidc-token") ?? process.env.VERCEL_OIDC_TOKEN;
  return own ? { token: own, method: "oidc" } : null;
}

export async function POST(request: Request): Promise<Response> {
  const origin = new URL(request.url).origin;
  let caller;
  try {
    caller = await teamCallerFromBearer(request.headers.get("authorization"));
  } catch (err) {
    // The sign-in server could not be asked. Said as that: a 401 would send the person to sign in again for nothing.
    console.error("[academy] could not check the token:", err instanceof Error ? err.message : err);
    return refuse(503, "The app could not check your sign-in. Try again in a moment.");
  }
  if (!caller) return refuse(401, "Sign in to use the Academy's connector.", { "WWW-Authenticate": `Bearer resource_metadata="${origin}${RESOURCE_METADATA_PATH}"` });
  // The connector's declared permission (ADR 0013).
  if (!caller.access.may("academy.manage")) return refuse(403, "You may not change the Academy's courses.");

  const key = voiceKey(request);
  const tools = connectorTools({ personId: caller.actor.personId, origin }, undefined, { speak: key ? speakThrough(key) : undefined });
  return answerMcp(request, { info: SERVER_INFO, instructions: SERVER_INSTRUCTIONS, failed: FAILED, tools });
}

// No session, so there is no stream for the server to speak on and nothing to end.
const notOffered = () => refuse(405, "This connector answers POST requests only.", { Allow: "POST" });
export const GET = notOffered;
export const DELETE = notOffered;
