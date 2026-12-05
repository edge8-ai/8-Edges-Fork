// A join link's token (ADR 0038): its shape, how it is made and hashed, and
// the path that carries it. The token is the only guard on the two public join
// steps, so this is the one place that knows those things. Settings → Access
// makes tokens through newJoinToken; the join page's lookup (findLiveJoinLink
// in join-links.ts) refuses a token that is not shaped like one before it
// reads anything. Only the hash is ever stored, so reading the table does not
// let anyone join.
import { createHash, randomBytes } from "node:crypto";

/** 32 random bytes, base64url: 43 characters of [A-Za-z0-9_-]. */
const TOKEN_SHAPE = /^[A-Za-z0-9_-]{43}$/;

/** Whether a string could be a token newJoinToken made: anything else opens no link. */
export const isJoinTokenShaped = (token: string) => TOKEN_SHAPE.test(token);

/** A new token from the operating system's CSPRNG. Shown once, never stored. */
export function newJoinToken(): string {
  return randomBytes(32).toString("base64url");
}

/** The token's SHA-256 as 64 lower-case hex characters: what join_links.token_hash holds. */
export function hashJoinToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

/** The path a link's address opens. The address is the site's origin and this. */
export const joinLinkPath = (token: string) => `/team/join/${token}`;
