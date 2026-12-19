import { describe, expect, it } from "vitest";

import { CLAIM_STATUSES, isUnpaid, type ClaimStatus } from "./claim-rules";
import { approvedStillToPay, keepUnpaid } from "./owed";
import type { MyClaimSummary } from "./my-claims";

// What a leaver is still owed (O1.159). The unpaid statuses decide whether a
// leaver may sign in at all, so every status is pinned, not just the ones in
// the list.
const claim = (status: ClaimStatus, totalVnd: number, over: Partial<MyClaimSummary> = {}): MyClaimSummary => ({
  id: `c-${status}-${totalVnd}`,
  title: status,
  status,
  receipts: 1,
  totalVnd,
  ratePending: 0,
  declined: 0,
  figureWord: null,
  line: "",
  ...over,
});

describe("isUnpaid", () => {
  it("counts a claim on its way, sent back, approved or in a run, and nothing else", () => {
    const unpaid = CLAIM_STATUSES.filter((s) => isUnpaid(s));
    expect(unpaid).toEqual(["submitted", "checked", "sent_back", "approved", "in_run"]);
  });
});

describe("keepUnpaid", () => {
  it("leaves out drafts never sent, and claims rejected, settled or paid", () => {
    const all = CLAIM_STATUSES.map((s) => claim(s, 100));
    expect(keepUnpaid(all).map((c) => c.status)).toEqual(["submitted", "checked", "sent_back", "approved", "in_run"]);
  });
});

describe("approvedStillToPay", () => {
  it("adds what is approved or in a run, and nothing still being checked or fixed", () => {
    const claims = [claim("in_run", 558_962), claim("approved", 1_240_000), claim("sent_back", 90_000), claim("submitted", 70_000), claim("checked", 50_000)];
    expect(approvedStillToPay(claims)).toBe(1_798_962);
  });

  it("leaves out a claim that settles an advance, whose figure is what was spent", () => {
    expect(approvedStillToPay([claim("approved", 500_000, { figureWord: "spent" }), claim("in_run", 100_000)])).toBe(100_000);
  });

  it("is nothing when nothing is approved", () => {
    expect(approvedStillToPay([claim("submitted", 70_000)])).toBe(0);
  });
});
