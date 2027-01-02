import { beforeEach, describe, expect, it, vi } from "vitest";

// Which paid invoices earn a referrer a commission. The tables are small
// in-memory ones that apply the filters the code sends, so "AIO never counts"
// and "a voided invoice never counts" fail when a filter is dropped, not only
// when its name changes. What one commission writes is the database function's
// (record_referral_commission); here it answers as it would.

type Row = Record<string, unknown>;
const h = vi.hoisted(() => ({
  tables: {} as Record<string, Row[]>,
  errors: {} as Record<string, string>,
  rpcCalls: [] as { invoice: string; affiliate: string }[],
  recorded: new Set<string>(),
  answer: new Map<string, { outcome?: string; error?: string }>(),
  audited: [] as Row[],
}));

function query(table: string) {
  let rows = [...(h.tables[table] ?? [])];
  const b = {
    select: () => b,
    eq: (col: string, v: unknown) => ((rows = rows.filter((r) => r[col] === v)), b),
    in: (col: string, vs: unknown[]) => ((rows = rows.filter((r) => vs.includes(r[col]))), b),
    not: (col: string) => ((rows = rows.filter((r) => r[col] != null)), b),
    or: () => ((rows = rows.filter((r) => r.referrer_id != null || r.referrer_company_id != null)), b),
    order: () => b,
    range: (from: number, to: number) => ((rows = rows.slice(from, to + 1)), b),
    then: (resolve: (v: unknown) => unknown) =>
      Promise.resolve(
        h.errors[table] ? { data: null, error: { message: h.errors[table] } } : { data: rows, error: null },
      ).then(resolve),
  };
  return b;
}

vi.mock("@/kernel/data/supabase", () => ({
  companyOs: {
    from: query,
    rpc: (_name: string, args: { p_invoice: string; p_affiliate: string }) => ({
      single: async () => {
        h.rpcCalls.push({ invoice: args.p_invoice, affiliate: args.p_affiliate });
        const scripted = h.answer.get(args.p_invoice);
        if (scripted?.error) return { data: null, error: { message: scripted.error } };
        const outcome = scripted?.outcome ?? (h.recorded.has(args.p_invoice) ? "already" : "credited");
        h.recorded.add(args.p_invoice);
        return { data: { outcome, commission_id: outcome === "already" ? null : `cm-${args.p_invoice}` }, error: null };
      },
    }),
  },
}));
vi.mock("@/kernel/audit/audit", () => ({ recordAudit: async (row: Row) => void h.audited.push(row) }));

import { accrueReferralCommissions, referralsByCompany } from "./referral-accrual";

const deal = (over: Row = {}) => ({
  company_id: "client",
  referrer_id: "partner-person",
  referrer_company_id: "partner-co",
  created_at: "2026-07-06T00:00:00Z",
  ...over,
});
const invoice = (id: string, over: Row = {}) => ({
  id,
  entity: "edge8",
  status: "paid",
  company_id: "client",
  txn_date: "2026-08-10",
  ...over,
});
const code = (over: Row = {}) => ({
  id: "code-1",
  person_id: "partner-person",
  company_id: "partner-co",
  active: true,
  program_type: "commission",
  ...over,
});

const credited = () => h.rpcCalls.map((c) => c.invoice);

beforeEach(() => {
  h.tables = { deals: [deal()], affiliates: [code()], invoices: [] };
  h.errors = {};
  h.rpcCalls.length = 0;
  h.recorded.clear();
  h.answer.clear();
  h.audited.length = 0;
});

describe("accrueReferralCommissions", () => {
  it("records a paid invoice of a referred client for the referrer's code", async () => {
    h.tables.invoices = [invoice("inv-1")];
    await accrueReferralCommissions({ entity: "edge8" });
    expect(h.rpcCalls).toEqual([{ invoice: "inv-1", affiliate: "code-1" }]);
    expect(h.audited).toEqual([
      expect.objectContaining({ table: "affiliate_commissions", recordId: "cm-inv-1", operation: "insert" }),
    ]);
  });

  it("changes nothing the second time the same invoice is synced", async () => {
    h.tables.invoices = [invoice("inv-1")];
    await accrueReferralCommissions({ entity: "edge8" });
    await accrueReferralCommissions({ entity: "edge8" });
    expect(h.audited).toHaveLength(1);
  });

  it("never counts a voided, open, overdue or partly paid invoice", async () => {
    // A partly paid invoice still carries a balance, so the ledger says open or overdue.
    h.tables.invoices = ["voided", "open", "overdue"].map((status) => invoice(status, { status }));
    await accrueReferralCommissions({ entity: "edge8" });
    expect(credited()).toEqual([]);
  });

  it("never counts an AIO invoice, nor runs on an AIO sync", async () => {
    h.tables.invoices = [invoice("aio-1", { entity: "aio" })];
    await accrueReferralCommissions({ entity: "edge8" });
    expect(credited()).toEqual([]);

    h.tables.invoices = [invoice("inv-1")];
    await accrueReferralCommissions({ entity: "aio" });
    expect(credited()).toEqual([]);
  });

  it("leaves a client nobody referred, and an unmapped customer, alone", async () => {
    h.tables.deals = [deal(), deal({ company_id: "direct", referrer_id: null, referrer_company_id: null })];
    h.tables.invoices = [invoice("inv-1", { company_id: "direct" }), invoice("inv-2", { company_id: null })];
    await accrueReferralCommissions({ entity: "edge8" });
    expect(credited()).toEqual([]);
  });

  it("skips a referrer with no live commission code", async () => {
    h.tables.invoices = [invoice("inv-1")];
    for (const codes of [[], [code({ active: false })], [code({ program_type: "discount" })]]) {
      h.tables.affiliates = codes;
      await accrueReferralCommissions({ entity: "edge8" });
    }
    expect(credited()).toEqual([]);
  });

  it("does not reach back to invoices dated before the referral", async () => {
    h.tables.invoices = [invoice("before", { txn_date: "2026-07-05" }), invoice("same-day", { txn_date: "2026-07-06" })];
    await accrueReferralCommissions({ entity: "edge8" });
    expect(credited()).toEqual(["same-day"]);
  });

  it("records the others when one fails, then reports the failure", async () => {
    h.tables.invoices = [invoice("bad"), invoice("no-rate"), invoice("good")];
    h.answer.set("bad", { error: "connection reset" });
    h.answer.set("no-rate", { outcome: "no_usd_value" });
    await expect(accrueReferralCommissions({ entity: "edge8" })).rejects.toThrow(/connection reset.*no-rate has no USD value/);
    expect(h.audited.map((a) => a.recordId)).toEqual(["cm-good"]);
  });

  it("fails rather than finding no referrals when a read fails", async () => {
    h.errors.deals = "timeout";
    await expect(accrueReferralCommissions({ entity: "edge8" })).rejects.toThrow(/referred deals/);
    h.errors = { invoices: "timeout" };
    await expect(accrueReferralCommissions({ entity: "edge8" })).rejects.toThrow(/paid Edge8 invoices/);
  });
});

describe("referralsByCompany", () => {
  it("gives a client to the first referrer, however the deals arrive", () => {
    const later = deal({ referrer_id: "other", referrer_company_id: null, created_at: "2026-12-02T00:00:00Z" });
    const codes = [code(), code({ id: "code-2", person_id: "other", company_id: null })];
    expect(referralsByCompany([later, deal()], codes).get("client")).toEqual({ affiliateId: "code-1", since: "2026-07-06" });
  });

  it("finds the code by company first, then by person", () => {
    const codes = [code({ id: "by-person", company_id: null }), code({ id: "by-company", person_id: null })];
    expect(referralsByCompany([deal()], codes).get("client")?.affiliateId).toBe("by-company");
    expect(referralsByCompany([deal({ referrer_company_id: null })], codes).get("client")?.affiliateId).toBe("by-person");
  });
});
