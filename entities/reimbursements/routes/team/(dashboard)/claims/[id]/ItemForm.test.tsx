import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { MyDocument, MyItem } from "@/entities/reimbursements/lib/my-claims";

// The receipt form's "How you paid" field (AD.15): every way the column allows,
// the empty choice for nobody having said, and a saved answer shown back, so
// that saving a receipt again never wipes what its owner said.
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh() {} }) }));
vi.mock("../item-file-actions", () => ({ removeOwnItemFile: vi.fn(), startOwnItemFile: vi.fn() }));
vi.mock("../actions", () => ({
  addOwnItem: vi.fn(),
  cancelOwnUpload: vi.fn(),
  confirmOwnUpload: vi.fn(),
  markOwnItemRemoved: vi.fn(),
  openOwnFile: vi.fn(),
  refileOwnDocument: vi.fn(),
  removeOwnItem: vi.fn(),
  startOwnDrop: vi.fn(),
  unjoinOwnDocument: vi.fn(),
  updateOwnItem: vi.fn(),
}));

import { ItemForm } from "./ItemForm";

const may = { "reimbursements.mine": true };
const render = (item?: Partial<MyItem>) =>
  renderToStaticMarkup(<ItemForm claimId="claim-1" item={item as MyItem | undefined} companies={[]} removal="delete" may={may} onDone={() => {}} />);
const ACME = { id: "co-acme", name: "Acme Pty Ltd" };
const rebilling = (item: Partial<MyItem>) =>
  renderToStaticMarkup(<ItemForm claimId="claim-1" item={{ id: "item-1", amount: 126000, currency: "vnd", ...item } as MyItem} companies={[ACME]} removal="delete" may={may} onDone={() => {}} />);
const field = (html: string) => html.slice(html.indexOf("How you paid"), html.indexOf("</select>", html.indexOf("How you paid")));

describe("ItemForm: how you paid", () => {
  it("offers each way, and starts on nobody having said", () => {
    const html = field(render());
    for (const words of ["Not said", "Bank transfer", "Card", "Cash"]) expect(html).toContain(words);
    expect(html).toContain('<option value="" selected="">Not said</option>');
  });

  it("shows back what was saved", () => {
    expect(field(render({ id: "item-1", amount: 126000, currency: "vnd", paidHow: "card" }))).toContain('<option value="card" selected="">Card</option>');
  });
});

// The searchable client picker (O1.161). Its open list needs a browser; what
// can be read here is what the closed picker says.
describe("ItemForm: the client to rebill", () => {
  it("asks for a client until one is picked", () => {
    const html = rebilling({ rebill: true, rebillCompany: null });
    expect(html).toContain('aria-label="Client to rebill"');
    expect(html).toContain("Pick the client…");
  });

  it("shows the picked client, to a screen reader too", () => {
    const html = rebilling({ rebill: true, rebillCompany: ACME });
    expect(html).toContain('aria-label="Client to rebill: Acme Pty Ltd"');
    expect(html).not.toContain("Pick the client…");
  });

  it("stays away until the receipt is tagged", () => {
    expect(rebilling({ rebill: false, rebillCompany: null })).not.toContain("Client to rebill");
  });
});

// O1.164: the photo or file of the payment, and notes for the checker.
describe("ItemForm: the file and the notes", () => {
  const doc = (kind: MyDocument["kind"], over: Partial<MyDocument> = {}): MyDocument => ({ id: kind, kind, filename: `${kind}.png`, mimeType: "image/png", sizeBytes: 35_000, replacedAt: null, ...over });
  const saved = (over: Partial<MyItem>) => render({ id: "item-1", label: "Locksmith", amount: 180_000, currency: "vnd", boughtInVietnam: true, documents: [], ...over });

  it("shows nothing to someone who may not make claims", () => {
    expect(renderToStaticMarkup(<ItemForm claimId="claim-1" companies={[]} removal="delete" may={{}} onDone={() => {}} />)).toBe("");
  });

  it("offers one file and notes on a new receipt, and nothing to remove", () => {
    const html = render();
    expect(html).toContain("Photo or file of the payment");
    expect(html).toContain("Drop a file here, or click to choose");
    expect(html).toContain("Notes (optional)");
    expect(html).not.toMatch(/No receipt\? Write why|Remove receipt/);
  });

  it("shows back the notes and the file already saved, in place of the drop box", () => {
    const html = saved({ notes: "Two keys.\nOne at reception.", documents: [doc("receipt")] });
    expect(html).toContain("Two keys.\nOne at reception.</textarea>");
    expect(html).toContain("receipt.png");
    expect(html).toContain('aria-label="What receipt.png is"');
    expect(html).not.toContain("Drop a file here");
    expect(html).toContain("Remove receipt");
  });

  it("asks why there is no receipt when the file is a bank transfer on its own, wherever it was bought", () => {
    for (const boughtInVietnam of [true, false]) {
      const html = saved({ boughtInVietnam, documents: [doc("bank_deduction")], lostReceiptNote: "The host gives none." });
      expect(html.match(/The host gives none\./g)).toHaveLength(1);
      expect(html).toContain("No receipt? Write why");
      expect(html).not.toContain("Lost the receipt?");
    }
  });

  it("does not ask beside a receipt, and lets the joined deduction be unjoined", () => {
    const html = saved({ currency: "usd", amount: 11111, boughtInVietnam: false, documents: [doc("receipt"), doc("bank_deduction")] });
    expect(html).not.toContain("No receipt? Write why");
    expect(html.match(/>Unjoin<\/button>/g)).toHaveLength(1);
  });

  it("offers the drop box again when the only file was replaced", () => {
    expect(saved({ documents: [doc("receipt", { replacedAt: "2026-12-24T00:00:00Z" })] })).toContain("Drop a file here");
  });
});
