// Server-only. Whether one member's policy approves its own requests. Its own
// small read, because the answer decides whether leave already taken may be
// cancelled, and a failed read must not pass for "no".
import { orFallback } from "@/kernel/data/read";
import { memberRequestRules } from "./request-rules";

/** False when the member has no policy; null when the read failed. */
export const policyApprovesItself = (teamMemberId: string): Promise<boolean | null> =>
  orFallback(memberRequestRules(teamMemberId).then((rules) => rules?.auto_approve === true), "[time-off] approval mode", null);
