import { beforeEach, describe, expect, it, vi } from "vitest";

// An affiliate sees and redeems the commissions of their own codes and nobody
// else's (I2.332.3). The fake applies the filters, so a dropped one answers the
// other affiliate's commission and fails.
vi.mock("@/kernel/data/supabase", async () => (await import("./testing/scoped-tables")).scopedSupabase());
// billing's own questions stay real, running on the fake above.
vi.mock("@/entities/billing", async () => ({
  ...(await vi.importActual<typeof import("@/entities/billing/lib/affiliate-commissions")>("@/entities/billing/lib/affiliate-commissions")),
  ...(await vi.importActual<typeof import("@/entities/billing/lib/commission-settlement")>("@/entities/billing/lib/commission-settlement")),
}));
vi.mock("@/entities/contacts", () => ({ affiliateCodesOfPersonOrCompanies: vi.fn(), primaryCompanyIdsOfPerson: vi.fn() }));
vi.mock("@/entities/crm", () => ({ dealsReferredBy: vi.fn() }));

import { affiliateCodesOfPersonOrCompanies, primaryCompanyIdsOfPerson } from "@/entities/contacts";
import { dealsReferredBy } from "@/entities/crm";
import { chooseRedemptionForActor, getReferralsForActor } from "./referrals";
import { actorOf, fail, resetTables, writes } from "./testing/scoped-tables";

const acme = actorOf("p-acme", { acme: "admin" });
const TRY_AGAIN = { ok: false, error: "Could not check your commissions. Try again." };
const failure = { data: null, error: { message: "connection reset" } } as never;

const commission = (holder: string) => ({
  id: `cm-${holder}`, affiliate_id: `aff-${holder}`, source_event: "invoice_paid", source_ref: `INV-${holder}`, gross_cents: 10000,
  commission_cents: null, redemption_choice: null, payout_id: null, created_at: "2026-12-01", payout: null,
});

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  resetTables({ affiliate_commissions: [commission("acme"), commission("bolt")] });
  vi.mocked(primaryCompanyIdsOfPerson).mockReset().mockResolvedValue({ data: [], error: null } as never);
  vi.mocked(affiliateCodesOfPersonOrCompanies).mockReset().mockResolvedValue({ data: [{ id: "aff-acme", code: "ACME", active: true }], error: null } as never);
  vi.mocked(dealsReferredBy).mockReset().mockResolvedValue({ data: [], error: null } as never);
});

describe("an affiliate's commissions", () => {
  it("are those of their own codes, and another affiliate's do not come at all", async () => {
    const own = await getReferralsForActor(acme);
    expect(own.commissions.map((c) => c.id)).toEqual(["cm-acme"]);
    expect(own).toMatchObject({ code: "ACME", pendingCount: 1 });
  });

  it("count a company's codes only for its admin or primary contact, never for somebody who only looks at it", async () => {
    vi.mocked(primaryCompanyIdsOfPerson).mockResolvedValue({ data: [{ company_id: "crisp" }], error: null } as never);
    await getReferralsForActor(actorOf("p-mixed", { acme: "admin", bolt: "viewer", dune: "contributor" }));
    expect(vi.mocked(affiliateCodesOfPersonOrCompanies).mock.calls).toEqual([["p-mixed", ["crisp", "acme"]]]);
  });

  it("raise when a read fails, rather than showing none", async () => {
    fail("affiliate_commissions");
    await expect(getReferralsForActor(acme)).rejects.toThrow("own commissions");
  });

  it.each([
    ["primary companies", primaryCompanyIdsOfPerson],
    ["affiliate codes", affiliateCodesOfPersonOrCompanies],
    ["referred deals", dealsReferredBy],
  ])("raise when the %s cannot be read", async (what, read) => {
    (read as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(failure);
    await expect(getReferralsForActor(acme)).rejects.toThrow(what);
  });
});

describe("the choice of how to take a commission", () => {
  it("is recorded on their own commission", async () => {
    expect(await chooseRedemptionForActor(acme, "cm-acme", "work_credit")).toEqual({ ok: true });
    expect(writes).toEqual([{ table: "affiliate_commissions", row: expect.objectContaining({ redemption_choice: "work_credit", commission_cents: 2000 }), to: ["cm-acme"] }]);
  });

  it("is refused on another affiliate's, and nothing is written", async () => {
    expect(await chooseRedemptionForActor(acme, "cm-bolt", "cash")).toEqual({ ok: false, error: "Commission not found." });
    expect(writes).toEqual([]);
  });

  it("says to try again when their codes or the commission cannot be read, and nothing is written", async () => {
    vi.mocked(affiliateCodesOfPersonOrCompanies).mockResolvedValueOnce(failure);
    expect(await chooseRedemptionForActor(acme, "cm-acme", "cash")).toEqual(TRY_AGAIN);
    fail("affiliate_commissions");
    expect(await chooseRedemptionForActor(acme, "cm-acme", "cash")).toEqual(TRY_AGAIN);
    expect(writes).toEqual([]);
  });

  it("does not hide a mistake in the code behind those words, which no second try would fix", async () => {
    vi.mocked(affiliateCodesOfPersonOrCompanies).mockRejectedValueOnce(new TypeError("rows is not iterable"));
    await expect(chooseRedemptionForActor(acme, "cm-acme", "cash")).rejects.toThrow(TypeError);
    expect(writes).toEqual([]);
  });
});
