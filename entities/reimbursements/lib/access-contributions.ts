// What reimbursements tells the access resolver (ADR 0013, O1.159): a leaver
// who is still owed money is a Leaver, and lands on the page that shows it.
//
// The Leaver role is the only one a leaver can hold (kernel/identity/access.ts),
// so it is the one implier asked about them (forLeavers), and it asks nobody
// else: someone on the team sees their claims on My claims. The role ends by
// itself when the last claim is paid, because the fact behind it is read on
// every request; there is nothing to revoke.
import type { AccessContributions } from "@/kernel/identity/access-contributions";
import { hasUnpaidClaims } from "./owed";
import { OWED_PATH } from "./paths";

export const accessContributions: AccessContributions = {
  impliers: [
    {
      role: "leaver",
      because: "has left the team and is still owed a claim",
      forLeavers: true,
      holds: async (s) => s.isLeaver && (await hasUnpaidClaims(s.personId)),
    },
  ],
  landings: [{ permission: "reimbursements.owed", path: OWED_PATH }],
};
