import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh() {} }) }));
vi.mock("./actions", () => ({ savePolicy: vi.fn(), reviewPolicy: vi.fn() }));
const { listPolicyEdits } = vi.hoisted(() => ({ listPolicyEdits: vi.fn() }));
vi.mock("@/entities/time-off/lib/policy-edit", () => ({ listPolicyEdits }));

import { toPolicySummary } from "@/entities/time-off/lib/policy";
import { PolicyEditor } from "./PolicyEditor";
import { PolicyHistory } from "./PolicyHistory";
import { PolicyReviewPanel } from "./PolicyReviewPanel";

const policy = (auto_approve: boolean) =>
  toPolicySummary({
    id: "pol", name: "A policy", auto_approve, policy_text: null, year_basis: "calendar", accrual_cadence: "monthly",
    tiers: [{ fromYear: 1, hoursPerYear: 96 }], hours_per_day: 8, min_increment_hours: 4, carry_cap_hours: 8,
    bank_leave_types: ["vacation"], honour_imported_balance: false, counts_from: "probation_end", leave_types: [],
  });

describe("PolicyEditor (O1.175)", () => {
  it("asks for a review first on a policy that approves itself", () => {
    const html = renderToStaticMarkup(<PolicyEditor policy={policy(true)} />);
    expect(html).toContain("Review changes");
    expect(html).not.toContain("Save policy");
  });

  it("keeps the one save button on a policy a person decides", () => {
    const html = renderToStaticMarkup(<PolicyEditor policy={policy(false)} />);
    expect(html).toContain("Save policy");
    expect(html).not.toContain("Review changes");
  });
});

describe("PolicyReviewPanel", () => {
  const render = (over: object = {}) =>
    renderToStaticMarkup(
      <PolicyReviewPanel
        pending={false}
        onSave={() => {}}
        onBack={() => {}}
        review={{
          changes: [{ label: "Carry-over cap", from: "8 hours", to: "0 hours" }],
          moves: [
            { id: "1", name: "Ana", before: 2.5, after: 1.5, lostBefore: 1.5, lostAfter: 1.5 },
            { id: "2", name: "Bo", before: 1, after: 1, lostBefore: 0, lostAfter: 1 },
          ],
          moved: 1, members: 9, lostLabel: "Lost on 1 January", ...over,
        }}
      />,
    );

  it("says who moves, by how much, and how many stay", () => {
    const html = render();
    for (const text of ["1 of 9 balances changes today", "−1 d", "Same", "0 d → 1 d", "7 other members stay the same.", "Save policy", "Keep editing"]) expect(html).toContain(text);
  });

  it("shows no table when nobody moves", () => {
    const html = render({ moves: [], moved: 0 });
    expect(html).toContain("No balance changes today");
    expect(html).not.toContain("<table");
  });
});

describe("PolicyHistory", () => {
  const render = async () => renderToStaticMarkup(await PolicyHistory({ policyId: "pol" }));

  it("lists an edit with its time in Vietnam", async () => {
    listPolicyEdits.mockResolvedValue({
      hasMore: false,
      edits: [{ id: "1", at: "2026-12-31T02:12:00Z", who: "Ana Admin", changes: [{ label: "Carry-over cap", from: "8 hours", to: "16 hours" }], balances: "3 of 9" }],
    });
    const html = await render();
    for (const text of ["Dec 31, 2026", "09:12", "Ana Admin", "Carry-over cap: 8 hours → 16 hours", "3 of 9"]) expect(html).toContain(text);
  });

  it("says so when the history cannot be read, rather than showing none", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    listPolicyEdits.mockRejectedValue(new Error("timeout"));
    const html = await render();
    expect(html).toContain("could not be read");
    expect(html).not.toContain("No edits recorded yet");
  });
});
