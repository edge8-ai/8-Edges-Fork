import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { JoinerRowView } from "@/entities/company-os/lib/join-settle";

// The Joined by link card on Settings → Access → Invitations (I2.299.5), as
// the page renders it. Anyone holding access.explain reads who joined, through
// which link, as what and when; Confirm and Remove are access.manage's alone.
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh() {} }) }));
vi.mock("@/entities/company-os/lib/join-settle-actions", () => ({ confirmJoinerAction: vi.fn(), removeJoinerAction: vi.fn() }));

const { JoinedByLinkCard } = await import("./JoinedByLinkCard");

// Made-up joiners.
const JOINERS: JoinerRowView[] = [
  {
    id: "j-1",
    personId: "p-1",
    name: "Avery Example",
    email: "avery@example.com",
    linkLabel: "December intake",
    employmentType: "full_time",
    joinedAt: "2026-12-02T09:00:00.000Z",
  },
  {
    id: "j-2",
    personId: "p-2",
    name: "Sam Example",
    email: "sam@example.com",
    linkLabel: "December intake",
    employmentType: "contract",
    joinedAt: "2026-12-01T09:00:00.000Z",
  },
];

const MANAGE = { "access.manage": true };
const EXPLAIN = { "access.manage": false };
const draw = (may: Record<string, boolean>, joiners = JOINERS) => renderToStaticMarkup(<JoinedByLinkCard joiners={joiners} may={may} bundles={[]} />);

describe("JoinedByLinkCard", () => {
  it("gives a manager every unsettled joiner with Confirm and Remove", () => {
    const html = draw(MANAGE);
    expect(html).toContain("2 to confirm");
    expect(html).toContain("Avery Example");
    expect(html).toContain("sam@example.com");
    expect(html.match(/>Confirm</g)).toHaveLength(2);
    expect(html.match(/>Remove</g)).toHaveLength(2);
  });

  it("shows an access.explain holder the same joiners without Confirm or Remove", () => {
    const html = draw(EXPLAIN);
    expect(html).toContain("2 to confirm");
    expect(html).toContain("Avery Example");
    expect(html).toContain("avery@example.com");
    expect(html).toContain("December intake");
    expect(html).toContain("Contractor");
    expect(html).toContain("Dec 2, 2026");
    expect(html).not.toContain(">Confirm<");
    expect(html).not.toContain(">Remove<");
  });

  // Review item 22: the intro told an access.explain holder to confirm or
  // remove joiners, which they cannot do.
  it("tells a manager to confirm or remove, and an access.explain holder only who decides", () => {
    expect(draw(MANAGE)).toContain(
      "They joined through a join link and can open the Team pages, but they do not count as current staff until you confirm them. Confirm keeps them, and you can add roles as you do. Remove takes their login back.",
    );
    const read = draw(EXPLAIN);
    expect(read).toContain(
      "They joined through a join link and can open the Team pages. They do not count as current staff until someone who manages access confirms them, or removes them.",
    );
    expect(read).not.toContain("you confirm");
    expect(read).not.toContain("Confirm keeps");
  });

  // Review item 24, spec story 34: Confirm with no roles is one click, so the
  // row's Confirm runs at once; roles are picked through Confirm with roles.
  it("gives a manager a one-click Confirm and, when there are roles to grant, Confirm with roles", () => {
    const bundle = { key: "revenue", name: "Revenue", sentence: "", owner: "", opens: "", locked: false };
    const html = renderToStaticMarkup(<JoinedByLinkCard joiners={JOINERS} may={MANAGE} bundles={[bundle]} />);
    expect(html.match(/>Confirm</g)).toHaveLength(2);
    expect(html.match(/>Confirm with roles</g)).toHaveLength(2);
    // No dialog is open until a button is pressed.
    expect(html).not.toContain('role="dialog"');
    expect(draw(MANAGE)).not.toContain("Confirm with roles");
    expect(draw(EXPLAIN)).not.toContain("Confirm with roles");
  });

  it("says Unknown for the type of a joiner whose link could not be read", () => {
    const html = draw(EXPLAIN, [{ ...JOINERS[0], employmentType: null }]);
    expect(html).toContain('data-label="Joins as">Unknown<');
    expect(html).not.toContain("Full-time");
  });

  it("says nobody is waiting when every joiner is settled", () => {
    const html = draw(MANAGE, []);
    expect(html).toContain("Nobody is waiting.");
    expect(html).not.toContain("to confirm");
  });
});
