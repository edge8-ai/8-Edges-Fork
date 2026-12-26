// The reason Settings → Access asks for before a write that changes who holds
// what: a grant, a revoke, an invitation, its Cancel, and Confirm (with roles)
// or Remove on a join link's joiner. One rule, so the server's refusal and the
// button a form keeps disabled cannot drift apart. Client-safe: the dialogs
// read REASON_MIN to decide when their button wakes up.
import { z } from "zod";

/** The fewest characters a reason may have once trimmed. */
export const REASON_MIN = 3;
/** The most characters a reason may have. */
export const REASON_MAX = 500;
/** What a form or action says when the reason is too short. */
export const REASON_TOO_SHORT = "Say why, in a few words.";

export const Reason = z.string().trim().min(REASON_MIN, REASON_TOO_SHORT).max(REASON_MAX);

/** Whether a typed reason will pass `Reason`: what keeps a form's button disabled until it would. */
export const reasonReady = (text: string): boolean => {
  const length = text.trim().length;
  return length >= REASON_MIN && length <= REASON_MAX;
};
