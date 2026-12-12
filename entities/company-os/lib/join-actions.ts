"use server";

// The two public steps of joining through a link (I2.299.4). Neither can ask
// who is calling: the caller has no session and no person yet. ADR 0038 makes
// the join link's token their guard instead, so each opens with
// requireJoinLink(token), which refuses before anything else is read or
// written, and both are listed in scripts/action-auth-allowlist.json with that
// reason. The work is in join.ts.
import { finishJoin, requireJoinLink, submitJoin, type FinishResult, type SubmitResult } from "./join";
import { JOIN_REFUSED, JoinInput } from "./join-plan";
import { JoinFinishToken } from "./join-signed";

/** The form: email a sealed link to the address typed in. Writes nothing. */
export async function submitJoinAction(token: string, raw: unknown): Promise<SubmitResult> {
  const gate = await requireJoinLink(token);
  if (!gate.ok) return gate;
  const input = JoinInput.safeParse(raw);
  if (!input.success) return { ok: false, error: input.error.issues[0]?.message ?? "Give your name and work email.", code: "invalid" };
  return submitJoin(token, gate.link, input.data);
}

/** The button behind the emailed link: make the joiner and answer where to sign them in. */
export async function finishJoinAction(token: string, sealed: string): Promise<FinishResult> {
  const gate = await requireJoinLink(token);
  if (!gate.ok) return gate;
  const parsed = JoinFinishToken.safeParse(sealed);
  // Not even the shape of a token: refused like a tampered one.
  if (!parsed.success) return JOIN_REFUSED;
  return finishJoin(gate.link, parsed.data);
}
