import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { maskAccount, OwedBankDetails } from "./OwedBankDetails";
import { OwedReceipts } from "./OwedReceipts";

// A leaver's view is read-only (O1.159): their account shown by its last four
// digits, and no control anywhere on it.
describe("OwedBankDetails", () => {
  it("shows the account by its last four digits only", () => {
    expect(maskAccount("0071 0004 4821")).toBe("•••• 4821");
    expect(maskAccount("4821")).toBe("4821");
    const html = renderToStaticMarkup(<OwedBankDetails details={{ bankName: "Vietcombank", accountNumber: "007100044821", branch: "CN Hồ Chí Minh" }} />);
    expect(html).toContain("•••• 4821");
    expect(html).not.toContain("007100044821");
    expect(html).toContain("Vietcombank");
  });

  it("offers nothing to press", () => {
    const html = renderToStaticMarkup(<OwedBankDetails details={{ bankName: "Vietcombank", accountNumber: "007100044821", branch: "" }} />);
    expect(html).not.toMatch(/<(button|input|form|a)\b/);
  });

  it("says when no bank details are on file", () => {
    expect(renderToStaticMarkup(<OwedBankDetails details={null} />)).toContain("No bank details on file.");
  });
});

describe("OwedReceipts", () => {
  const item = (over: Record<string, unknown> = {}) =>
    ({
      id: "i-1",
      label: "AIO Pad · Nov 18, 2026",
      description: null,
      seller: null,
      boughtOn: "2026-11-18",
      category: "equipment",
      amount: 308_982,
      currency: "VND",
      amountVnd: 308_982,
      fxRate: null,
      fxSource: "",
      fxAsOf: null,
      chargedVnd: null,
      boughtInVietnam: true,
      lostReceiptNote: null,
      paidHow: null,
      rebill: false,
      rebillCompany: null,
      notes: null,
      typedByHand: false,
      olderThan90Days: false,
      declined: false,
      declineReason: null,
      removed: null,
      documents: [{ id: "d-1", kind: "receipt", filename: "IMG_1479.PNG", mimeType: "image/png", sizeBytes: 1, replacedAt: null }],
      reading: null,
      flags: [],
      duplicateOfItemId: null,
      ...over,
    }) as Parameters<typeof OwedReceipts>[0]["items"][number];

  it("names each receipt's file without linking to it, and leaves removed receipts out", () => {
    const html = renderToStaticMarkup(<OwedReceipts items={[item(), item({ id: "i-2", label: "Gone", removed: { at: "2026-11-19", reason: null } })]} />);
    expect(html).toContain("IMG_1479.PNG");
    expect(html).not.toContain("Gone");
    expect(html).not.toMatch(/<(button|input|form|a)\b/);
  });
});
