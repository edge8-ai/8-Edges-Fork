import { describe, expect, it } from "vitest";
import { canClientManagerUpdateSentPart } from "./manager-update";
import type { ClientReviewFacts, CycleFacts, CycleMemberFacts, ReviewParts } from "./rules";

// T1.111. A client manager may update the part they sent until the
// skip-manager marks the member Reviewed. Each test states one thing that
// opens or ends that window, from plain facts.

const WHEN = "2026-12-23T03:00:00Z";
const RIGHT_LINK = { tokenMatches: true };

/** An open cycle with a skip-manager, where the member and the client manager have both sent. */
const sent = (over: { cycle?: Partial<CycleFacts>; member?: Partial<CycleMemberFacts>; parts?: Partial<ReviewParts> } = {}): ClientReviewFacts => ({
  cycle: { closedAt: null, hasSkipManager: true, skipManagerLinkCancelled: false, ...over.cycle },
  member: { withdrawnAt: null, raterUnlockedAt: null, skipWaivedAt: null, releasedAt: null, ...over.member },
  parts: { member: { status: "submitted" }, clientManager: { status: "submitted", linkCancelled: false }, skipManager: { status: "open" }, ...over.parts },
});

describe("a client manager may update the part they sent until the skip-manager marks it (T1.111)", () => {
  it("is open after they send, while the skip-manager has not marked the member", () => {
    expect(canClientManagerUpdateSentPart(sent(), RIGHT_LINK)).toBe(true);
    expect(canClientManagerUpdateSentPart(sent({ parts: { skipManager: { status: "draft" } } }), RIGHT_LINK)).toBe(true);
  });

  it("closes once the skip-manager marks the member Reviewed", () => {
    expect(canClientManagerUpdateSentPart(sent({ parts: { skipManager: { status: "submitted" } } }), RIGHT_LINK)).toBe(false);
  });

  const ends: Array<[string, ClientReviewFacts]> = [
    ["the owner waives the mark", sent({ member: { skipWaivedAt: WHEN } })],
    ["the review is released", sent({ member: { releasedAt: WHEN } })],
    ["the member is withdrawn", sent({ member: { withdrawnAt: WHEN } })],
    ["the cycle closes", sent({ cycle: { closedAt: WHEN } })],
    ["their link is cancelled", sent({ parts: { clientManager: { status: "submitted", linkCancelled: true } } })],
  ];
  it.each(ends)("closes when %s", (_label, facts) => {
    expect(canClientManagerUpdateSentPart(facts, RIGHT_LINK)).toBe(false);
  });

  it("never opens in a cycle with no skip-manager: a part there locks on send", () => {
    expect(canClientManagerUpdateSentPart(sent({ cycle: { hasSkipManager: false }, parts: { skipManager: null } }), RIGHT_LINK)).toBe(false);
  });

  it("is nobody's by a wrong token", () => {
    expect(canClientManagerUpdateSentPart(sent(), { tokenMatches: false })).toBe(false);
  });

  it("is never the way to fill a part they have not sent: that part is simply still open", () => {
    expect(canClientManagerUpdateSentPart(sent({ parts: { clientManager: { status: "open", linkCancelled: false } } }), RIGHT_LINK)).toBe(false);
    expect(canClientManagerUpdateSentPart(sent({ parts: { clientManager: null } }), RIGHT_LINK)).toBe(false);
  });

  it("waits while the member corrects a part the owner reopened, unless the owner unlocked the manager's", () => {
    const correcting = { member: { status: "open", reopened: true } } as const;
    expect(canClientManagerUpdateSentPart(sent({ parts: correcting }), RIGHT_LINK)).toBe(false);
    expect(canClientManagerUpdateSentPart(sent({ member: { raterUnlockedAt: WHEN }, parts: correcting }), RIGHT_LINK)).toBe(true);
  });

  it("does not depend on the skip-manager's own link: a cancelled one is not a mark", () => {
    expect(canClientManagerUpdateSentPart(sent({ cycle: { skipManagerLinkCancelled: true } }), RIGHT_LINK)).toBe(true);
  });
});
