import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { JoinLinkRowView } from "@/entities/company-os/lib/join-links";

// The Join links card on Settings → Access → Invitations (I2.299.3), as the
// page renders it. Anyone holding access.explain reads the live links; New
// join link and Revoke are access.manage's alone. On an instance with no email
// sender both kinds of viewer read why no link is made here, where the button
// would be.
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh() {} }) }));
vi.mock("@/entities/company-os/lib/join-link-actions", () => ({ createJoinLinkAction: vi.fn(), revokeJoinLinkAction: vi.fn() }));

const { JoinLinksCard } = await import("./JoinLinksCard");

// The page passes join-links.ts's JOIN_LINKS_NEED_EMAIL; that module reads the
// database, so the card is handed a stand-in sentence here.
const JOIN_LINKS_NEED_EMAIL = "This instance cannot send email, so it cannot make join links.";

// A made-up link and maker.
const LINK: JoinLinkRowView = {
  id: "l-1",
  label: "January starters",
  employmentType: "full_time",
  allowedDomains: ["example.com"],
  expiresAt: "2026-12-10T08:00:00.000Z",
  cap: 20,
  useCount: 2,
  createdBy: "p-1",
  createdAt: "2026-12-03T08:00:00.000Z",
  madeBy: "Avery Example",
};

const MANAGE = { "access.manage": true };
const EXPLAIN = { "access.manage": false };

const draw = (may: Record<string, boolean>, unavailable: string | null = null) =>
  renderToStaticMarkup(<JoinLinksCard links={[LINK]} may={may} defaultDomain="example.com" unavailable={unavailable} />);

describe("JoinLinksCard", () => {
  it("gives a manager the links, New join link and Revoke", () => {
    const html = draw(MANAGE);
    expect(html).toContain("January starters");
    expect(html).toContain("New join link");
    expect(html).toContain("Revoke");
  });

  it("shows an access.explain holder the same links without New join link or Revoke", () => {
    const html = draw(EXPLAIN);
    expect(html).toContain("January starters");
    expect(html).toContain("@example.com");
    expect(html).toContain("2 of 20");
    expect(html).toContain("Avery Example");
    expect(html).not.toContain("New join link");
    expect(html).not.toContain("Revoke");
  });

  it.each([
    ["a manager", MANAGE],
    ["an access.explain holder", EXPLAIN],
  ])("tells %s why no link can be made on an instance with no email sender, in place of the button", (_who, may) => {
    const html = draw(may, JOIN_LINKS_NEED_EMAIL);
    expect(html).toContain(JOIN_LINKS_NEED_EMAIL);
    expect(html).not.toContain("New join link");
  });

  it("says nothing about email where links can be made", () => {
    expect(draw(EXPLAIN)).not.toContain(JOIN_LINKS_NEED_EMAIL);
  });
});
