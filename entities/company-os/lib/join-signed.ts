// Server only. The sealed token a join email carries (I2.299.4, ADR 0038): the
// link's id, the email and the full name typed into the form, when it was
// issued and an expiry an hour out. Submit writes nothing to the database, so
// this token is the only thing that remembers what was asked for, and only the
// person who received the email sent to that address can present it.
//
// The token travels in a GET query string, which servers, proxies and browser
// history keep, so it is encrypted, not only signed: AES-256-GCM, whose tag also
// proves the token is ours and untouched. Nothing readable about the joiner is
// in the address. The key is derived from the instance's own server secret
// (SUPABASE_SECRET_KEY, which every instance has) for this one purpose, as a
// signing key is, so no instance needs new configuration, the secret itself
// never seals anything a browser sees, and the purpose, bound in as associated
// data, keeps a join token from being read as any other token.
import { createCipheriv, createDecipheriv, createHmac, randomBytes } from "node:crypto";
import { z } from "zod";
import { nowSeconds } from "@/kernel/identity/signed-token";
import { JOIN_EMAIL_HOURS } from "./join-plan";

const PURPOSE = "join-link-finish";
const CIPHER = "aes-256-gcm";
const IV_BYTES = 12;
const TAG_BYTES = 16;

/** What the form asked for: the link, and who wants to join through it. */
export type JoinClaim = { linkId: string; email: string; fullName: string };
/** A claim read back from a believed token, with when its email went out. */
export type OpenedJoinClaim = JoinClaim & { issuedAt: Date };

/**
 * The shape of a sealed token as it arrives in ?finish= or the Finish action:
 * one base64url string. The page and the action parse it with this one schema.
 */
export const JoinFinishToken = z.string().regex(/^[A-Za-z0-9_-]+$/).max(2000);

const Payload = z.object({ l: z.string(), e: z.string(), n: z.string(), iat: z.number(), exp: z.number() });

function key(): Buffer {
  const root = process.env.SUPABASE_SECRET_KEY;
  if (!root) throw new Error("SUPABASE_SECRET_KEY must be set to seal join emails");
  return createHmac("sha256", root).update("edge8.join-link.seal.v1").digest();
}

/** The token for one join email, good for JOIN_EMAIL_HOURS from `nowSec`. */
export async function sealJoinClaim(claim: JoinClaim, nowSec = nowSeconds()): Promise<string> {
  const payload = { l: claim.linkId, e: claim.email, n: claim.fullName, iat: nowSec, exp: nowSec + JOIN_EMAIL_HOURS * 3600 };
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(CIPHER, key(), iv, { authTagLength: TAG_BYTES });
  cipher.setAAD(Buffer.from(PURPOSE));
  const body = Buffer.concat([cipher.update(JSON.stringify(payload), "utf8"), cipher.final()]);
  return Buffer.concat([iv, body, cipher.getAuthTag()]).toString("base64url");
}

/**
 * The claim a token holds, or null when it is not ours, was altered, is not a
 * token at all, or its hour is over. Callers have no use for which of those it
 * was: every one is the same refusal. Never throws on what arrives from a URL.
 */
export async function readJoinClaim(token: string | null | undefined, nowSec = nowSeconds()): Promise<OpenedJoinClaim | null> {
  if (!JoinFinishToken.safeParse(token).success) return null;
  const raw = Buffer.from(token as string, "base64url");
  if (raw.length <= IV_BYTES + TAG_BYTES) return null;
  let json: string;
  try {
    const decipher = createDecipheriv(CIPHER, key(), raw.subarray(0, IV_BYTES), { authTagLength: TAG_BYTES });
    decipher.setAAD(Buffer.from(PURPOSE));
    decipher.setAuthTag(raw.subarray(raw.length - TAG_BYTES));
    json = Buffer.concat([decipher.update(raw.subarray(IV_BYTES, raw.length - TAG_BYTES)), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return null;
  }
  const p = Payload.safeParse(parsed);
  if (!p.success || p.data.exp <= nowSec) return null;
  return { linkId: p.data.l, email: p.data.e, fullName: p.data.n, issuedAt: new Date(p.data.iat * 1000) };
}
