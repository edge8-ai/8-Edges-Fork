import type { AccessToken, PropertySource } from "@/entities/property/lib/source";
import { LoginFailed, sharedAccessToken, type LoginFailure, type LoginStore } from "@/kernel/sync/shared-login";
import { mustRows } from "@/kernel/data/read";
import { mustWrite, propertyDb } from "./db";

// The login to the agency's own system: one row of property_connections, shared by every run. The
// rules of refreshing it are the kernel's (kernel/sync/shared-login.ts); this holds where the row is
// and how a person makes one. Tokens never leave this file except as the header of a read.

type Source = Pick<PropertySource, "id" | "name" | "login">;
type ConnectionRow = { access_token: string | null; refresh_token: string | null; access_token_expires_at: string | null };

function loginStore(system: string): LoginStore {
  return {
    async load() {
      const rows = mustRows(
        await propertyDb.from("property_connections").select("access_token, refresh_token, access_token_expires_at").eq("system", system).limit(1),
        "[property] the connection",
      ) as ConnectionRow[];
      const row = rows[0];
      return row ? { accessToken: row.access_token, refreshToken: row.refresh_token, accessTokenExpiresAt: row.access_token_expires_at } : null;
    },
    async swap(spent, rotation) {
      const res = await propertyDb
        .from("property_connections")
        .update({
          access_token: rotation.accessToken,
          // A system that does not rotate keeps the refresh token it was sent.
          refresh_token: rotation.refreshToken ?? spent,
          access_token_expires_at: rotation.accessTokenExpiresAt,
          last_refreshed_at: rotation.at,
        })
        .eq("system", system)
        .eq("refresh_token", spent)
        .select("system");
      mustWrite(res, "the refreshed login");
      return (res.data ?? []).length > 0;
    },
  };
}

/**
 * The run's access token. It is read once and kept; `force` gets another after the system refused
 * it, unless another reader has refreshed it since, whose token is used. One failed login is the
 * run's answer from then on: a second request with the same refresh token is never made.
 */
export function runLogin(source: Source, failedBefore: LoginFailure | null): { token: AccessToken; failed: () => LoginFailed | null } {
  const store = loginStore(source.id);
  let token: string | null = null;
  let failed: LoginFailed | null = null;
  return {
    failed: () => failed,
    async token({ force }) {
      if (failed) throw failed;
      if (token && !force) return token;
      const refused = token;
      const seen: LoginStore = {
        ...store,
        load: async () => {
          const stored = await store.load();
          return stored && refused && stored.accessToken === refused ? { ...stored, accessToken: null } : stored;
        },
      };
      try {
        const login = await sharedAccessToken(source.name, {
          store: seen,
          exchange: (refreshToken) => source.login.postToken({ grant_type: "refresh_token", refresh_token: refreshToken }),
          now: new Date(),
          failedBefore,
        });
        token = login.token;
        return token;
      } catch (err) {
        if (err instanceof LoginFailed) failed = err;
        throw err;
      }
    },
  };
}

/** Whether the deployment has every variable this system's login needs. */
export const isConfigured = (source: Source): boolean => source.login.variables.every((name) => Boolean(process.env[name]));

export type Connection = { connectedBy: string | null; connectedAt: string; scope: string; lastRefreshedAt: string | null };

/** Who connected it and when, and never a token; null when nobody has. */
export async function connectionOf(source: Source): Promise<Connection | null> {
  const rows = mustRows(
    await propertyDb.from("property_connections").select("connected_by, connected_at, scope, last_refreshed_at").eq("system", source.id).limit(1),
    "[property] who connected it",
  ) as { connected_by: string | null; connected_at: string; scope: string; last_refreshed_at: string | null }[];
  const row = rows[0];
  return row ? { connectedBy: row.connected_by, connectedAt: row.connected_at, scope: row.scope, lastRefreshedAt: row.last_refreshed_at } : null;
}

/** The code a person came back from the system's own sign-in with, exchanged for the login every run shares. */
export async function connect(source: Source, code: string, codeVerifier: string, personId: string): Promise<{ ok: true } | { ok: false; error: string }> {
  let tokens: { access_token?: unknown; refresh_token?: unknown; expires_in?: unknown; scope?: unknown };
  try {
    const answer = await source.login.postToken({ grant_type: "authorization_code", code, code_verifier: codeVerifier });
    if (answer.status < 200 || answer.status > 299) return { ok: false, error: `${source.name} refused the sign-in (${answer.status}). Please try again.` };
    tokens = JSON.parse(answer.body) as typeof tokens;
  } catch (err) {
    console.error("[property] the sign-in was not exchanged", err instanceof Error ? err.message : err);
    return { ok: false, error: `${source.name} did not answer. Please try again.` };
  }
  if (typeof tokens.access_token !== "string" || !tokens.access_token) return { ok: false, error: `${source.name} returned no access.` };
  if (typeof tokens.refresh_token !== "string" || !tokens.refresh_token) return { ok: false, error: `${source.name} returned no lasting access, so the sync would stop within the hour.` };
  const now = new Date();
  const seconds = Number(tokens.expires_in);
  const res = await propertyDb.from("property_connections").upsert(
    {
      system: source.id,
      access_token: tokens.access_token,
      refresh_token: tokens.refresh_token,
      access_token_expires_at: seconds > 0 ? new Date(now.getTime() + seconds * 1000).toISOString() : null,
      scope: typeof tokens.scope === "string" ? tokens.scope : source.login.scope,
      connected_by: personId,
      connected_at: now.toISOString(),
      last_refreshed_at: now.toISOString(),
    },
    { onConflict: "system" },
  );
  if (res.error) {
    console.error("[property] the connection was not saved", res.error.message);
    return { ok: false, error: "The connection was not saved. Please try again." };
  }
  return { ok: true };
}

/**
 * Removes our login, so every run skips. The system itself is never told, since its own disconnect
 * may not be reversible, and the copied records and cursors stay. False when there was none.
 */
export async function disconnect(source: Source): Promise<boolean> {
  const res = await propertyDb.from("property_connections").delete().eq("system", source.id).select("system");
  mustWrite(res, "disconnect");
  return (res.data ?? []).length > 0;
}
