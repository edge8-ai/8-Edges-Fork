import { describe, expect, it } from "vitest";
import {
  accountantApprovalText,
  invoiceMissing,
  purchaseStage,
  requesterApprovalText,
  stallOf,
  stalledDigestText,
  type PurchaseFacts,
} from "./equipment-purchase-rules";

const base: PurchaseFacts = {
  status: "pending",
  created_at: "2026-11-23T03:00:00Z",
  decided_at: null,
  ordered_at: null,
  equipment_id: null,
  invoice_file_path: null,
};
const at = (p: Partial<PurchaseFacts>): PurchaseFacts => ({ ...base, ...p });

describe("purchaseStage", () => {
  it("reads an approved request with an order as ordered", () => {
    expect(purchaseStage(at({ status: "approved" }))).toBe("approved");
    expect(purchaseStage(at({ status: "approved", ordered_at: "2026-11-24T03:00:00Z" }))).toBe("ordered");
    expect(purchaseStage(at({ status: "fulfilled" }))).toBe("fulfilled");
  });
});

describe("invoiceMissing", () => {
  it("is owed once ordered and until the PDF is on file", () => {
    expect(invoiceMissing(at({ status: "approved" }))).toBe(false);
    expect(invoiceMissing(at({ status: "approved", ordered_at: "2026-11-24T03:00:00Z" }))).toBe(true);
    expect(invoiceMissing(at({ status: "fulfilled", ordered_at: "2026-11-24T03:00:00Z" }))).toBe(true);
    expect(invoiceMissing(at({ status: "fulfilled", ordered_at: "2026-11-24T03:00:00Z", invoice_file_path: "request/x/1.pdf" }))).toBe(false);
  });
});

describe("stallOf", () => {
  // Monday 2026-11-30: three working days back is Wednesday 2026-11-25.
  const monday = "2026-11-30";

  it("flags a decision waiting more than 3 working days, not one inside them", () => {
    expect(stallOf(at({ created_at: "2026-11-25T03:00:00Z" }), monday)).toBe("decide");
    expect(stallOf(at({ created_at: "2026-11-26T03:00:00Z" }), monday)).toBeNull();
  });

  it("counts the request day in Saigon, not UTC", () => {
    // 18:00 UTC on the 25th is 01:00 on the 26th in Saigon: inside the window.
    expect(stallOf(at({ created_at: "2026-11-25T18:00:00Z" }), monday)).toBeNull();
  });

  it("flags an approval not ordered after 5 working days", () => {
    expect(stallOf(at({ status: "approved", decided_at: "2026-11-23T03:00:00Z" }), monday)).toBe("order");
    expect(stallOf(at({ status: "approved", decided_at: "2026-11-24T03:00:00Z" }), monday)).toBeNull();
  });

  it("flags an order not delivered after 14 days", () => {
    expect(stallOf(at({ status: "approved", ordered_at: "2026-11-16T03:00:00Z" }), monday)).toBe("deliver");
    expect(stallOf(at({ status: "approved", ordered_at: "2026-11-17T03:00:00Z" }), monday)).toBeNull();
  });

  it("flags a delivery whose red invoice is still missing 14 days after the order", () => {
    expect(stallOf(at({ status: "fulfilled", ordered_at: "2026-11-16T03:00:00Z" }), monday)).toBe("invoice");
    expect(stallOf(at({ status: "fulfilled", ordered_at: "2026-11-16T03:00:00Z", invoice_file_path: "p.pdf" }), monday)).toBeNull();
  });

  it("never flags a declined request", () => {
    expect(stallOf(at({ status: "declined", created_at: "2026-08-01T03:00:00Z" }), monday)).toBeNull();
  });
});

describe("the notices", () => {
  it("tells the requester to buy through the accountant, by bank transfer, with a red invoice", () => {
    const text = requesterApprovalText({ greeting: "Hà", item: "monitor", accountant: "Trong" });
    expect(text).toContain("Hi Hà, your monitor request is approved.");
    expect(text).toContain("work with Trong");
    expect(text).toContain("company bank transfer");
    expect(text).toContain("red invoice (hóa đơn đỏ) in Edge8's name");
    expect(text).toContain("don't pay for it yourself");
  });

  it("gives the accountant the item, the rules and the link", () => {
    const text = accountantApprovalText({ greeting: "Trong", requester: "Hà", item: "monitor", reason: "Second screen", neededBy: "30 Nov 2026", url: "https://x/team/finance/equipment" });
    expect(text).toContain("monitor for Hà");
    expect(text).toContain("Reason: Second screen");
    expect(text).toContain("company bank transfer");
    expect(text).toContain("https://x/team/finance/equipment");
  });

  it("sends no digest when nothing stalled", () => {
    expect(stalledDigestText([], "u")).toBeNull();
    expect(stalledDigestText([{ who: "Trung", item: "monitor", stall: "decide" }], "u")).toBe(
      "1 equipment request has stalled:\n• Trung, monitor: waiting for your decision\nu",
    );
  });
});
