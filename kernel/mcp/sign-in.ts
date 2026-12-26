// Server-only. Where an MCP client signs a person in (RFC 9728).
//
// A client that calls a connector without a good token is answered 401 with the
// address of a small document, "protected resource metadata", which names the
// connector and the server that signs people in for it.
//
// Supabase Auth's OAuth 2.1 server is the authorization server. Its issuer is
// the project's own supabase.co address, not the custom domain the app talks
// to, and a client checks that the issuer it is told matches the metadata it
// fetches, so the issuer is read from Supabase's metadata rather than built
// from NEXT_PUBLIC_SUPABASE_URL.
import { requireEnv } from "@/kernel/config/env";

/**
 * Where a connector's document is served: the address RFC 9728 gives it, which
 * is where a client that is not told one looks. next.config.mjs rewrites it to
 * the connector's own route.
 */
export const metadataPath = (connectorPath: string): string => `/.well-known/oauth-protected-resource${connectorPath}`;

/** The authorization server's issuer, from Supabase's own metadata document. */
async function authorizationServerIssuer(): Promise<string> {
  const base = requireEnv("NEXT_PUBLIC_SUPABASE_URL").replace(/\/$/, "");
  const res = await fetch(`${base}/.well-known/oauth-authorization-server/auth/v1`, { next: { revalidate: 3600 } });
  if (!res.ok) throw new Error(`Supabase OAuth metadata answered ${res.status}; is the OAuth server enabled?`);
  const body = (await res.json()) as { issuer?: unknown };
  if (typeof body.issuer !== "string" || !body.issuer) throw new Error("Supabase OAuth metadata has no issuer");
  return body.issuer;
}

/**
 * The document for one connector. `path` is written without its last slash: a
 * client checks the address it was given against this one and refuses to sign
 * in when its own is the shorter of the two, so a name ending in "/" would turn
 * away anyone who typed the address without it.
 */
export async function resourceMetadata(origin: string, connector: { path: string; name: string; documentation?: string }) {
  return {
    resource: `${origin}${connector.path}`,
    authorization_servers: [await authorizationServerIssuer()],
    bearer_methods_supported: ["header"],
    // No "openid": a connector needs only the access token, and asking for an
    // OpenID ID token fails at Supabase's token exchange while the project signs
    // with its legacy HS256 secret ("HS256 is not supported for ID token
    // signing", Grok's first connection, 2026-11-14).
    scopes_supported: ["email", "profile"],
    resource_name: connector.name,
    ...(connector.documentation ? { resource_documentation: `${origin}${connector.documentation}` } : {}),
  };
}
