// Server-only. The leave types one member's policy lists for itself, for the
// request the Time Off page files. Its own small read, so filing a request does
// not compute a balance.
import { orFallback } from "@/kernel/data/read";
import { parseLeaveTypes, type LeaveTypeOption } from "../lib/policy";
import { memberRequestRules } from "./request-rules";

/**
 * Empty when the policy lists none, or the member has no policy; null when the
 * read failed. A caller that needs the rules for something else too hands in
 * `rulesOf`, so that one request reads them once.
 */
export const ownLeaveTypes = (teamMemberId: string, rulesOf: typeof memberRequestRules = memberRequestRules): Promise<LeaveTypeOption[] | null> =>
  orFallback(rulesOf(teamMemberId).then((rules) => parseLeaveTypes(rules?.leave_types ?? [])), "[time-off] leave types", null);
