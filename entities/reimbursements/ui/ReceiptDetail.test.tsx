import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { MyItem } from "../lib/my-claims";
import { ReceiptDetail } from "./ReceiptDetail";

// O1.164: the checker reads the owner's notes before comparing what was
// claimed with what the AI read.
const item = (notes: string | null) =>
  ({ id: "item-1", label: "Locksmith", amount: 180_000, currency: "vnd", amountVnd: 180_000, chargedVnd: null, fxRate: 1, fxSource: "none", boughtInVietnam: true, lostReceiptNote: null, paidHow: null, notes, removed: null, documents: [], reading: null, flags: [], duplicateOfItemId: null }) as unknown as MyItem;
const render = (notes: string | null) =>
  renderToStaticMarkup(
    <ReceiptDetail item={item(notes)} check={{ tone: "ok", label: "Matches", hint: null, rows: [{ field: "Amount", claimed: "180,000 VND", read: "180,000 VND", differs: false }] }} others={[]} documents={new Map()} open={() => null} controls={null} />,
  );

describe("ReceiptDetail: the owner's notes", () => {
  it("stand above the comparison, as they were written", () => {
    const html = render("Two keys.\nOne at reception.");
    expect(html).toContain("Notes from the owner");
    expect(html).toContain("Two keys.\nOne at reception.");
    expect(html.indexOf("Notes from the owner")).toBeLessThan(html.indexOf("<table"));
  });

  it("take no room when there are none", () => {
    expect(render(null)).not.toContain("Notes from the owner");
  });
});
