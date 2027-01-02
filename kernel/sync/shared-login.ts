// One login to another system, shared by every reader of it.
//
// A provider that rotates its refresh token on every use makes the token state,
// not configuration: two readers that each keep a copy log each other out. So
// the token lives in one stored row, and a rotation is written back only while
// the refresh token the exchange spent is still the stored one. The rows that
// write matched say who won. The loser re-reads and uses the winner's token.
//
// One failed login ends the run: no retry and no second exchange. A retry loop
// over a dead credential is how an account gets locked. A run every few minutes
// is such a loop too, so a refresh token already seen to fail is not sent again:
// one the provider refused waits for a person, and one it failed to answer for
// waits half an hour.
import { createHash } from "node:crypto";

export type StoredLogin = { refreshToken: string | null; accessToken: string | null; accessTokenExpiresAt: string | null };
type Rotation = { accessToken: string; refreshToken: string | null; accessTokenExpiresAt: string | null; at: string };

export type LoginStore = {
  load(): Promise<StoredLogin | null>;
  /** Writes the rotation where the stored refresh token is still `spent`; whether a row matched. Throws when the write failed. */
  swap(spent: string, rotation: Rotation): Promise<boolean>;
};

/** The provider's answer to one refresh. A request that never got an answer throws. */
type Answer = { status: number; body: string };
export type Exchange = (refreshToken: string) => Promise<Answer>;

/** The last login that failed, as a run records it. The fingerprint names the token without revealing it. */
export type LoginFailure = { fingerprint: string; refused: boolean; at: string };

/** The run could not log in, and must end now. */
export class LoginFailed extends Error {
  constructor(
    message: string,
    /** What the next run needs to leave this token alone; null when there was no token to try. */
    readonly failure: LoginFailure | null,
    /** Whether a token request was made in this run. */
    readonly exchanged: boolean,
  ) {
    super(message);
  }
}

/** Refresh a little early: a read made with an access token can itself run for a while. */
const HEADROOM_MS = 3 * 60_000;
const UNANSWERED_PAUSE_MS = 30 * 60_000;
/** The answers that refuse the token itself. A 408, a 429, a 5xx or a timeout is a failure to answer. */
const REFUSED = new Set([400, 401]);

const fingerprintOf = (token: string) => createHash("sha256").update(token).digest("hex").slice(0, 16);

function fresh(login: StoredLogin, now: Date): boolean {
  const expires = login.accessTokenExpiresAt ? Date.parse(login.accessTokenExpiresAt) : NaN;
  return Boolean(login.accessToken) && expires - now.getTime() > HEADROOM_MS;
}

/**
 * An access token for this run: the stored one while it is fresh, or at most one
 * exchange. `failedBefore` is the last failure a run recorded.
 */
export async function sharedAccessToken(
  name: string,
  { store, exchange, now, failedBefore = null }: { store: LoginStore; exchange: Exchange; now: Date; failedBefore?: LoginFailure | null },
): Promise<{ token: string; how: "reused" | "refreshed" | "winner's" }> {
  const stored = await store.load();
  if (!stored) throw new LoginFailed(`${name} is not connected`, null, false);
  if (fresh(stored, now)) return { token: stored.accessToken!, how: "reused" };
  const spent = stored.refreshToken;
  if (!spent) throw new LoginFailed(`${name} has no refresh token: connect it again`, null, false);

  const fingerprint = fingerprintOf(spent);
  if (failedBefore?.fingerprint === fingerprint && (failedBefore.refused || now.getTime() - Date.parse(failedBefore.at) < UNANSWERED_PAUSE_MS)) {
    const next = failedBefore.refused ? "Connect it again; the next run after that logs in." : "It did not answer then; one more try is made 30 minutes after that failure.";
    // The earlier failure is carried whole, so the pause runs from its first time.
    throw new LoginFailed(`${name} login failed at ${failedBefore.at} and the token has not changed since: not asking again. ${next}`, failedBefore, false);
  }

  let refused = false;
  let rotation: Rotation;
  try {
    const answer = await exchange(spent);
    // Stamped from when the provider answered, not when the run started.
    const at = new Date();
    refused = REFUSED.has(answer.status);
    if (answer.status < 200 || answer.status > 299) throw new Error(`answered ${answer.status}: ${answer.body.slice(0, 300)}`);
    const body = JSON.parse(answer.body) as { access_token?: unknown; refresh_token?: unknown; expires_in?: unknown };
    if (typeof body.access_token !== "string" || !body.access_token) throw new Error("the answer carried no access token");
    const seconds = Number(body.expires_in);
    rotation = {
      accessToken: body.access_token,
      refreshToken: typeof body.refresh_token === "string" && body.refresh_token ? body.refresh_token : null,
      accessTokenExpiresAt: seconds > 0 ? new Date(at.getTime() + seconds * 1000).toISOString() : null,
      at: at.toISOString(),
    };
  } catch (err) {
    const why = err instanceof Error ? err.message : String(err);
    throw new LoginFailed(`${name} login failed, not retrying: ${why}`, { fingerprint, refused, at: now.toISOString() }, true);
  }

  if (await store.swap(spent, rotation)) return { token: rotation.accessToken, how: "refreshed" };
  const winner = await store.load();
  if (winner && fresh(winner, now)) return { token: winner.accessToken!, how: "winner's" };
  throw new Error(`lost the ${name} token rotation to another reader, and its access token is not usable yet; the next run reads it`);
}
