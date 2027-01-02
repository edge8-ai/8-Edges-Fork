import { beforeEach, describe, expect, it, vi } from "vitest";
import { calls, fakeSupabase, resetFake, script } from "@/kernel/data/testing/fake-company-os";

// RB.26: once a receipt's files are read, its owner edits the amounts only.
// A receipt carrying its bank deduction is paid what the bank took, always.
vi.mock("@/kernel/data/supabase", () => fakeSupabase());
vi.mock("@/kernel/audit/audit", () => ({ recordAudit: async () => {} }));
vi.mock("./vnd-rates", () => ({ fxRateTable: {}, rateFor: async () => ({ rate: 25805, source: "techcombank", asOf: "2026-11-05" }) }));

const { updateItemAmounts } = await import("./item-amounts");

const CLAIM = "11111111-1111-4111-8111-111111111111";
const ITEM = "22222222-2222-4222-8222-222222222222";
const OWNER = "person-a";
const own = (currency: string) => ({ id: ITEM, removed_at: null, currency, reimbursement_claims: { id: CLAIM, status: "draft", person_id: OWNER, title: "Claude", submitted_at: null } });
const receipt = { kind: "receipt", replaced_at: null };
const deduction = { kind: "bank_deduction", replaced_at: null };
const saved = () => calls.find((c) => c.table === "reimbursement_claim_items" && c.ops[0] === "update")?.payloads[0];

function scriptItem(currency: string, docs: Record<string, unknown>[], boughtOn = "2026-11-05", inVietnam = currency === "vnd", over: Record<string, unknown> = {}) {
  script("reimbursement_claim_items", { data: own(currency) }, { data: { currency, bought_on: boughtOn, bought_in_vietnam: inVietnam, ...over } }, { data: [{ id: ITEM }] });
  script("reimbursement_files", { data: docs });
}

beforeEach(() => resetFake());

describe("a receipt carrying its bank deduction", () => {
  it("is paid the dong the owner corrects it to", async () => {
    scriptItem("usd", [receipt, deduction]);
    expect(await updateItemAmounts({ itemId: ITEM, personId: OWNER, amounts: { amount: 11111, currency: "usd", paidVnd: 2940000 } })).toEqual({ ok: true });
    expect(saved()).toMatchObject({ amount_cents: 11111, currency: "usd", charged_vnd: 2940000, amount_vnd: 2940000, fx_source: "card" });
  });

  it("refuses an empty paid amount: the bank deduction is what is paid", async () => {
    script("reimbursement_claim_items", { data: own("usd") }, { data: { currency: "usd", bought_on: "2026-11-05" } });
    script("reimbursement_files", { data: [receipt, deduction] });
    expect(await updateItemAmounts({ itemId: ITEM, personId: OWNER, amounts: { amount: 11111, currency: "usd", paidVnd: null } })).toEqual({
      ok: false,
      error: "Your bank deduction is what you are paid: enter the dong it shows.",
    });
    expect(saved()).toBeUndefined();
  });
});

describe("a receipt abroad with no bank deduction", () => {
  it("is paid at the bank's selling rate on its date when nothing is typed", async () => {
    scriptItem("usd", [receipt]);
    expect(await updateItemAmounts({ itemId: ITEM, personId: OWNER, amounts: { amount: 11111, currency: "usd" } })).toEqual({ ok: true });
    expect(saved()).toMatchObject({ charged_vnd: null, fx_rate: 25805, fx_source: "techcombank", amount_vnd: 2867194 });
  });

  it("is paid what the owner says the bank took", async () => {
    scriptItem("usd", [receipt]);
    expect(await updateItemAmounts({ itemId: ITEM, personId: OWNER, amounts: { amount: 11111, currency: "usd", paidVnd: 2937648 } })).toEqual({ ok: true });
    expect(saved()).toMatchObject({ charged_vnd: 2937648, amount_vnd: 2937648 });
  });
});

describe("a lone bank deduction", () => {
  it("is a dong amount", async () => {
    scriptItem("vnd", [deduction]);
    expect(await updateItemAmounts({ itemId: ITEM, personId: OWNER, amounts: { amount: 2937648, currency: "vnd" } })).toEqual({ ok: true });
    expect(saved()).toMatchObject({ amount_cents: 2937648, currency: "vnd", amount_vnd: 2937648 });
  });

  it("refuses another currency", async () => {
    script("reimbursement_claim_items", { data: own("vnd") }, { data: { currency: "vnd", bought_on: "2026-11-06" } });
    script("reimbursement_files", { data: [deduction] });
    expect((await updateItemAmounts({ itemId: ITEM, personId: OWNER, amounts: { amount: 11111, currency: "usd" } })).ok).toBe(false);
    expect(saved()).toBeUndefined();
  });
});

// O1.161. In Vietnam a reason for no receipt stands only on a bank deduction on
// its own. The database cannot say so (what a file is lives in another table),
// so this save is what holds it.
describe("a reason for no receipt", () => {
  const COMPANY = "44444444-4444-4444-8444-444444444444";
  const noReceipt = { reason: " The host gives no receipt. ", description: "Advance for meeting room", category: "client_entertainment" as const, rebill: true, rebillCompanyId: COMPANY };
  const save = (over: Partial<Parameters<typeof updateItemAmounts>[0]["amounts"]> = {}) =>
    updateItemAmounts({ itemId: ITEM, personId: OWNER, amounts: { amount: 880000, currency: "vnd", noReceipt, ...over } });

  it("is saved on a lone bank deduction, with what it was, its category and the client", async () => {
    scriptItem("vnd", [deduction]);
    expect(await save()).toEqual({ ok: true });
    expect(saved()).toMatchObject({
      amount_cents: 880000,
      amount_vnd: 880000,
      lost_receipt_note: "The host gives no receipt.",
      description: "Advance for meeting room",
      category: "client_entertainment",
      rebill: true,
      rebill_company_id: COMPANY,
    });
  });

  it("is refused on any other row, and nothing is written", async () => {
    for (const docs of [[receipt], [receipt, deduction], [], [{ ...deduction, replaced_at: "2026-12-24T00:00:00Z" }]]) {
      resetFake();
      scriptItem("vnd", docs);
      expect(await save()).toEqual({ ok: false, error: "A reason for no receipt goes only with a bank deduction on its own. Reload and try again." });
      expect(saved()).toBeUndefined();
    }
  });

  it("goes when its owner empties it, with the client to rebill, leaving what the purchase was", async () => {
    scriptItem("vnd", [deduction], undefined, true, { lost_receipt_note: "The host gives no receipt." });
    expect(await save({ noReceipt: null })).toEqual({ ok: true });
    expect(saved()).toMatchObject({ lost_receipt_note: null, rebill: false, rebill_company_id: null });
    expect(saved()).not.toHaveProperty("description");
  });

  it("leaves a rebill tag alone on a row that carried no reason", async () => {
    scriptItem("vnd", [receipt]);
    await save({ noReceipt: null });
    expect(saved()).not.toHaveProperty("rebill");
  });

  // RB.20: what the bank took is paid; the receipt's own amount stays as reference.
  it("keeps the amount of a receipt lost abroad beside the dong its deduction shows", async () => {
    scriptItem("usd", [deduction], undefined, false, { amount_cents: 11111, charged_vnd: 2867194, lost_receipt_note: "Lost on the train." });
    expect(await save({ amount: 2867000 })).toEqual({ ok: true });
    expect(saved()).toMatchObject({ amount_cents: 11111, currency: "usd", charged_vnd: 2867000, amount_vnd: 2867000, fx_source: "card" });
    expect(saved()).not.toHaveProperty("bought_in_vietnam");
  });

  it("goes when the row in Vietnam holds a receipt, and stays on one abroad", async () => {
    scriptItem("vnd", [receipt]);
    await save({ noReceipt: null });
    expect(saved()).toMatchObject({ lost_receipt_note: null });
    resetFake();
    scriptItem("usd", [receipt]);
    await save({ currency: "usd", noReceipt: null });
    expect(saved()).not.toHaveProperty("lost_receipt_note");
  });

  it("does not move a purchase abroad to Vietnam for being paid in dong", async () => {
    scriptItem("usd", [deduction]);
    expect(await save()).toEqual({ ok: true });
    expect(saved()).toMatchObject({ currency: "vnd", lost_receipt_note: "The host gives no receipt." });
    expect(saved()).not.toHaveProperty("bought_in_vietnam");
  });

  it("asks for the reason, what it was, and the client when it is to be rebilled", async () => {
    expect(await save({ noReceipt: { ...noReceipt, reason: "  " } })).toMatchObject({ ok: false, error: expect.stringContaining("Write why there is no receipt.") });
    expect(await save({ noReceipt: { ...noReceipt, description: "" } })).toMatchObject({ ok: false, error: expect.stringContaining("Say what it was.") });
    expect(await save({ noReceipt: { ...noReceipt, rebillCompanyId: "" } })).toMatchObject({ ok: false, error: expect.stringContaining("Pick the client to rebill.") });
    expect(calls).toHaveLength(0);
  });
});

it("moves a receipt abroad when its currency changes from dong", async () => {
  scriptItem("vnd", [receipt]);
  script("reimbursement_files", { data: [] }); // no red invoice to refile
  expect(await updateItemAmounts({ itemId: ITEM, personId: OWNER, amounts: { amount: 6280, currency: "aud" } })).toEqual({ ok: true });
  expect(saved()).toMatchObject({ currency: "aud", bought_in_vietnam: false });
});

it("refuses an amount that is not a positive whole number of minor units", async () => {
  expect((await updateItemAmounts({ itemId: ITEM, personId: OWNER, amounts: { amount: 0, currency: "usd" } })).ok).toBe(false);
  expect(calls).toHaveLength(0);
});
