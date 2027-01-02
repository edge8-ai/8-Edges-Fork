import { beforeEach, describe, expect, it, vi } from "vitest";
import { calls, fakeSupabase, resetFake, script, scriptStorage, storageCalls } from "@/kernel/data/testing/fake-company-os";

// O1.164: a file put on a receipt its owner typed, and taken off again without
// losing what they typed. On the kernel's fake, database and storage both.
vi.mock("@/kernel/data/supabase", () => fakeSupabase());
vi.mock("@/kernel/audit/audit", () => ({ recordAudit: async () => {} }));

const { removeTypedItemFile, startTypedItemFile } = await import("./typed-item-file");

const OWNER = "person-a";
const SUBMITTED_ONCE = "2026-10-05T03:00:00Z";
const claim = (status = "draft", submitted_at: string | null = null) => ({ id: "claim-1", status, person_id: OWNER, title: "Trip", submitted_at });
const ownItem = (over: Record<string, unknown> = {}) => ({ data: { id: "item-1", removed_at: null, currency: "vnd", reimbursement_claims: claim(), ...over } });
const ownFile = (c = claim()) => ({
  data: { id: "file-1", kind: "receipt", storage_path: "claim/claim-1/item-1/file-1.jpg", filename: "keys.jpg", confirmed_at: "2026-12-22T00:00:00Z", claim_item_id: "item-1", reimbursement_claim_items: { reimbursement_claims: c } },
});
const pdf = { name: "keys.pdf", size: 1000, type: "application/pdf" };
const writes = (table: string) => calls.filter((c) => c.table === table && c.ops[0] !== "select");
const start = () => startTypedItemFile({ itemId: "item-1", personId: OWNER, declared: pdf });

beforeEach(() => resetFake());

describe("adding a file to a receipt typed by hand", () => {
  const scriptStart = (currency: string) => {
    script("reimbursement_claim_items", ownItem({ currency }), { data: [{ id: "item-1" }] }, ownItem({ currency }));
    script("reimbursement_files", { data: [] }, { count: 0 }, { data: null });
    scriptStorage("createSignedUploadUrl", { data: { token: "tok" } });
  };

  it("marks the receipt as typed, so Edit keeps the whole form, and starts the upload", async () => {
    scriptStart("vnd");
    expect(await start()).toMatchObject({ ok: true, token: "tok" });
    expect(writes("reimbursement_claim_items")[0].payloads[0]).toEqual({ typed_by_hand: true });
    expect(writes("reimbursement_files")[0].payloads[0]).toMatchObject({ claim_item_id: "item-1", kind: "red_invoice" });
  });

  it("files a PDF for something paid abroad as its receipt: a red invoice exists only in dong", async () => {
    scriptStart("usd");
    expect((await start()).ok).toBe(true);
    expect(writes("reimbursement_files")[0].payloads[0]).toMatchObject({ kind: "receipt" });
  });

  it("refuses a second file, and a receipt that was removed, and writes nothing", async () => {
    script("reimbursement_claim_items", ownItem());
    script("reimbursement_files", { data: [{ id: "file-1" }] });
    expect(await start()).toEqual({ ok: false, error: "This receipt already has a file. Remove it first." });
    script("reimbursement_claim_items", ownItem({ removed_at: SUBMITTED_ONCE }));
    expect((await start()).ok).toBe(false);
    expect(calls.filter((c) => c.ops[0] !== "select")).toHaveLength(0);
  });
});

describe("taking a file off a receipt typed by hand", () => {
  const cleared = { ai_reading: null, ai_flags: [], duplicate_of_item_id: null };

  it("deletes it from a draft and clears what was read, so the next file is read", async () => {
    script("reimbursement_files", ownFile(), ownFile(), { data: [{ id: "file-1" }] }, { data: [] });
    scriptStorage("remove", { data: [] });
    script("reimbursement_claim_items", { data: { bought_in_vietnam: false } }, { data: null });
    expect(await removeTypedItemFile({ fileId: "file-1", personId: OWNER })).toEqual({ ok: true });
    expect(storageCalls).toHaveLength(1);
    // Abroad, a lost receipt may still be explained with no file at all, so that reason stays.
    expect(writes("reimbursement_claim_items").map((c) => c.payloads[0])).toEqual([cleared]);
  });

  it("marks it replaced on a claim that was ever submitted, and drops a reason that stood on it in Vietnam", async () => {
    const sentBack = claim("sent_back", SUBMITTED_ONCE);
    script("reimbursement_files", ownFile(sentBack), ownFile(sentBack), { data: [{ id: "file-1" }] }, { data: [] });
    script("reimbursement_claim_items", { data: { bought_in_vietnam: true } }, { data: null });
    expect(await removeTypedItemFile({ fileId: "file-1", personId: OWNER })).toEqual({ ok: true });
    expect(writes("reimbursement_files")[0].payloads[0]).toMatchObject({ replaced_by: OWNER });
    expect(storageCalls).toHaveLength(0);
    expect(writes("reimbursement_claim_items")[0].payloads[0]).toEqual({ ...cleared, lost_receipt_note: null });
  });

  it("keeps the reading while another file is still on the receipt", async () => {
    script("reimbursement_files", ownFile(), ownFile(), { data: [{ id: "file-1" }] }, { data: [{ id: "file-2" }] });
    scriptStorage("remove", { data: [] });
    expect(await removeTypedItemFile({ fileId: "file-1", personId: OWNER })).toEqual({ ok: true });
    expect(writes("reimbursement_claim_items")).toHaveLength(0);
  });
});
