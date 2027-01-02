import { describe, expect, it, vi } from "vitest";

// statusReportText is pure; the module's other half reads the store and the
// draft module builds a gateway site at load, so both are stubbed out.
vi.mock("@/kernel/data/supabase", () => ({ companyOs: {} }));
vi.mock("@/kernel/ai/gateway", () => ({
  aiSite: (decl: { site: string }) => ({ site: decl.site, model: "claude-test", clientIfConfigured: () => null }),
}));

import { statusReportText } from "./coach-evidence";

const DRAFT = {
  summary: "The release went out.",
  shipped: [{ factId: "F1", line: "Release 2.3 shipped." }],
  inProgress: [],
  next: [{ factId: "F2", line: "Billing export." }],
  needsFromClient: [{ factId: "F3", line: "Sign-off on the pricing page." }],
};

describe("statusReportText", () => {
  it("renders the model's draft as labelled lines, leaving out an empty section", () => {
    expect(statusReportText("Acme", { week: "2026-W49", aiDraft: DRAFT, bodyHtml: null, editedAt: null })).toBe(
      [
        '<status_report client="Acme" week="2026-W49">',
        "Summary: The release went out.",
        "Shipped: Release 2.3 shipped.",
        "Next: Billing export.",
        "Waiting on the client: Sign-off on the pricing page.",
        "</status_report>",
      ].join("\n"),
    );
  });

  it("prefers the page a person edited, as plain text", () => {
    const text = statusReportText("Acme", {
      week: "2026-W49",
      aiDraft: DRAFT,
      bodyHtml: "<h2>This week</h2><p>We shipped &amp; the client said <b>thanks</b>.</p>",
      editedAt: "2026-12-05T01:00:00Z",
    });
    expect(text).toContain("This week\nWe shipped & the client said thanks.");
    expect(text).not.toContain("Release 2.3");
  });

  it("is null for a report with nothing written yet", () => {
    expect(statusReportText("Acme", { week: "2026-W49", aiDraft: null, bodyHtml: null, editedAt: null })).toBeNull();
    expect(statusReportText("Acme", { week: "2026-W49", aiDraft: { summary: 1 }, bodyHtml: null, editedAt: null })).toBeNull();
  });

  it("keeps a quote mark in a company's name from breaking the tag", () => {
    expect(statusReportText('A "B" Co', { week: "2026-W49", aiDraft: DRAFT, bodyHtml: null, editedAt: null })).toContain("client=\"A 'B' Co\"");
  });
});
