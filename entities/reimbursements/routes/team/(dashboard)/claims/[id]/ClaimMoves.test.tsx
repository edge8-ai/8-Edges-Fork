import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

// O1.165: what is typed in an open receipt is not on the claim yet, so Submit
// waits until it is saved or cancelled.
const page = vi.hoisted(() => ({ open: null as string | null }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh() {}, push() {} }) }));
vi.mock("../actions", () => ({ deleteOwnDraft: vi.fn(), moveOwnClaim: vi.fn() }));
vi.mock("./OpenReceipt", async (actual) => ({ ...(await actual<typeof import("./OpenReceipt")>()), useOpenReceipt: () => ({ open: page.open, setOpen() {} }) }));

import { ClaimMoves } from "./ClaimMoves";
import { openReceipt } from "./OpenReceipt";

const render = (blockers: string[] = [], submit = true) =>
  renderToStaticMarkup(<ClaimMoves claimId="claim-1" can={{ submit, withdraw: !submit, delete: submit }} blockers={blockers} resubmit={false} />);
const WAITS = "Save or cancel the receipt you have open.";
const submitOff = (html: string) => /<button[^>]*\bdisabled=""[^>]*>Submit<\/button>/.test(html);

beforeEach(() => {
  page.open = null;
});

describe("ClaimMoves: Submit beside an open receipt", () => {
  it("is ready when nothing is open and nothing is missing", () => {
    expect(submitOff(render())).toBe(false);
    expect(render()).not.toContain("Why you cannot submit yet");
  });

  it("waits for a receipt being typed in, or being changed, and says so", () => {
    for (const open of ["new", "item-1"]) {
      page.open = open;
      expect(submitOff(render())).toBe(true);
      expect(render()).toContain(WAITS);
    }
  });

  it("keeps the claim's own reasons beside it", () => {
    page.open = "new";
    const html = render(["Add at least one receipt."]);
    expect(html).toContain(WAITS);
    expect(html).toContain("Add at least one receipt.");
  });

  it("says nothing on a claim that cannot be submitted", () => {
    page.open = "new";
    expect(render([], false)).not.toContain(WAITS);
  });
});

describe("the receipt that is open", () => {
  it("is the one picked, while it is still on the claim", () => {
    expect(openReceipt("new", [])).toBe("new");
    expect(openReceipt("item-1", ["item-1", "item-2"])).toBe("item-1");
    expect(openReceipt(null, ["item-1"])).toBeNull();
  });

  it("is none once that receipt was removed, so its closed form cannot hold Submit", () => {
    expect(openReceipt("item-1", ["item-2"])).toBeNull();
  });
});
