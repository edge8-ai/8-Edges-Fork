import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { MyDocument, MyItem } from "@/entities/reimbursements/lib/my-claims";

// O1.161: a bank transfer to somebody who gives no receipt is one row, not
// two. It offers to be joined or explained, and once it is explained it asks
// for nothing more.
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh() {} }) }));
vi.mock("./ReceiptDrop", () => ({ ReceiptDrop: () => null }));
vi.mock("../item-file-actions", () => ({ removeOwnItemFile: vi.fn(), startOwnItemFile: vi.fn() }));
vi.mock("../actions", () => ({
  addOwnItem: vi.fn(),
  cancelOwnUpload: vi.fn(),
  confirmOwnUpload: vi.fn(),
  joinOwnRow: vi.fn(),
  markOwnItemRemoved: vi.fn(),
  openOwnFile: vi.fn(),
  refileOwnDocument: vi.fn(),
  removeOwnItem: vi.fn(),
  startOwnDrop: vi.fn(),
  unjoinOwnDocument: vi.fn(),
  updateOwnItem: vi.fn(),
  updateOwnItemAmounts: vi.fn(),
}));

import { ClaimItems } from "./ClaimItems";
import { OpenReceiptProvider } from "./OpenReceipt";

const doc = (kind: MyDocument["kind"], filename: string): MyDocument => ({ id: filename, kind, filename, mimeType: "image/png", sizeBytes: 35_000, replacedAt: null });
const row = (over: Partial<MyItem> = {}): MyItem => ({
  id: "item-1",
  label: "chuyen-khoan.png",
  description: "chuyen-khoan.png",
  seller: null,
  boughtOn: null,
  category: "other",
  amount: 880_000,
  currency: "vnd",
  amountVnd: 880_000,
  fxRate: 1,
  fxSource: "none",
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
  documents: [doc("bank_deduction", "chuyen-khoan.png")],
  reading: null,
  flags: [],
  duplicateOfItemId: null,
  ...over,
});
const explained: Partial<MyItem> = { label: "Advance for meeting room", description: "Advance for meeting room", category: "client_entertainment", lostReceiptNote: "The host gives no receipt." };
const render = (items: MyItem[], removal: "delete" | null = "delete") =>
  renderToStaticMarkup(
    <OpenReceiptProvider changeable={items.map((i) => i.id)}>
      <ClaimItems claimId="claim-1" items={items} removal={removal} companies={[]} may={{ "reimbursements.mine": true }} />
    </OpenReceiptProvider>,
  );

describe("ClaimItems: a bank transfer on its own", () => {
  it("asks to be joined, or for the reason there is no receipt", () => {
    const html = render([row()]);
    expect(html).toContain("Not joined to a receipt");
    expect(html).toContain("Drop the receipt this paid for, then join them here.");
    expect(html).toContain("No receipt for this payment?");
    expect(html).toContain(">Write why instead</button>");
  });

  it("reads as one complete row once the reason is written, with Edit its one action", () => {
    const html = render([row(explained)]);
    expect(html).toContain("Advance for meeting room");
    expect(html).toContain("Bank deduction · Client entertainment");
    expect(html).toContain("<strong>Paid by bank transfer. The owner explains:</strong> The host gives no receipt.");
    expect(html).not.toMatch(/Not joined to a receipt|Drop the receipt this paid for|Write why instead|Lost abroad/);
    expect(html.match(/>Edit<\/button>/g)).toHaveLength(1);
  });

  it("is titled by what it was, with whoever the bank named beside it", () => {
    const html = render([row({ ...explained, seller: "NGUYEN VAN A", label: "NGUYEN VAN A · Dec 20, 2026" })]);
    expect(html).toContain('<div class="admin-list-title">Advance for meeting room</div>');
    expect(html).toContain("Client entertainment · NGUYEN VAN A");
  });

  it("offers nothing to write on a claim that is not the owner's to change", () => {
    expect(render([row()], null)).not.toContain("Write why instead");
  });

  it("still calls a receipt lost abroad what it is", () => {
    const abroad = row({ currency: "usd", amount: 11111, boughtInVietnam: false, documents: [], lostReceiptNote: "Left it in the taxi." });
    expect(render([abroad])).toContain("Lost abroad. The owner explains:");
  });
});

// O1.164: what its owner wrote for the checker shows on the row they saved.
describe("ClaimItems: notes", () => {
  it("shows them above the file, and says nothing when there are none", () => {
    const html = render([row({ notes: "Two keys.\nOne at reception.", typedByHand: true, documents: [doc("receipt", "keys.jpg")] })]);
    expect(html).toContain("<strong>Notes:</strong> Two keys.\nOne at reception.");
    expect(html.indexOf("Notes:")).toBeLessThan(html.indexOf("keys.jpg"));
    expect(render([row({ documents: [doc("receipt", "keys.jpg")] })])).not.toContain("Notes:");
  });
});
