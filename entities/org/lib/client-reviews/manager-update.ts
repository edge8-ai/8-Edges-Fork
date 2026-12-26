import { isClientManagerLinkValid, isPartSubmitted, type ClientReviewFacts, type PresentedLink } from "./rules";

// The client manager's window to update the part they already sent (T1.111),
// beside ./member-update for the same reason: a pure question of the facts,
// with no reads and no clock, in its own file for the file-size cap. The
// manager's list, their sent page, the form and the submit endpoint all ask
// this, so none of them can offer what another refuses.

/**
 * Whether the client manager may still update the part they already sent. It
 * stays theirs until the skip-manager marks the member Reviewed, which is when
 * the client has signed the review off. The owner waiving that mark, releasing
 * the review, closing the cycle or withdrawing the member ends it too, and so
 * does anything that ends their link.
 *
 * A cycle with no skip-manager has nobody whose reading would end the window,
 * so a part there locks when it is sent. After the mark, only the owner
 * reopening the part changes it.
 *
 * The manager rates beside the member's own answers, so a member's part the
 * owner reopened holds an update back until it is sent again, as it holds back
 * a first send (`canClientManagerFillPart`). A part not sent yet is that
 * rule's case, not this one.
 */
export function canClientManagerUpdateSentPart(facts: ClientReviewFacts, link: PresentedLink): boolean {
  if (!isClientManagerLinkValid(facts, link).ok || facts.member.releasedAt !== null) return false;
  if (!isPartSubmitted(facts.parts.clientManager)) return false;
  if (!facts.cycle.hasSkipManager || facts.member.skipWaivedAt !== null || isPartSubmitted(facts.parts.skipManager)) return false;
  return isPartSubmitted(facts.parts.member) || facts.member.raterUnlockedAt !== null;
}
