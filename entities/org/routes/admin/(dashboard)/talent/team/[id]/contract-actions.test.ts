import { beforeEach, describe, expect, it, vi } from "vitest";

// The contract actions (T1.107, T1.110): each one asks for people.pay on top of
// the page's atom, a replaced contract goes only once its replacement is on
// file, and every change leaves an audit row.
const store = {
  archiveContract: vi.fn(),
  contractBytes: vi.fn(),
  discardContractUpload: vi.fn(),
  saveContract: vi.fn(),
  startContractUpload: vi.fn(),
  updateContractDates: vi.fn(),
};
const audit = vi.fn();
let holds: string[] = [];
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/kernel/audit/audit", () => ({ recordAudit: (row: unknown) => audit(row) }));
vi.mock("@/kernel/identity/access-request", () => ({
  requirePermission: async () => ({ user: { email: "pay@example.test" }, personId: "p1", may: (atom: string) => holds.includes(atom) }),
}));
vi.mock("@/entities/org/lib/contracts", () => store);
vi.mock("@/entities/org/lib/contract-dates", async () => {
  const { z } = await import("zod");
  return { DatesReadSchema: z.any(), readContractDates: vi.fn() };
});

const { deleteContract, discardContractPdf, readContractPdf, saveContractDates, saveContractPdf, startContractPdf } = await import("./contract-actions");

const MEMBER = "11111111-1111-4111-8111-111111111111";
const OLD = "22222222-2222-4222-8222-222222222222";
function form(fields: Record<string, string>): FormData {
  const fd = new FormData();
  for (const [key, value] of Object.entries({ path: "p.pdf", filename: "new.pdf", starts_on: "2026-01-01", open_ended: "on", dates_read: "{}", ...fields })) fd.set(key, value);
  return fd;
}

beforeEach(() => {
  vi.clearAllMocks();
  holds = ["org.people", "people.pay"];
  store.contractBytes.mockResolvedValue({ ok: true, bytes: new Uint8Array([1]) });
  store.saveContract.mockResolvedValue({ ok: true, id: "new" });
  store.archiveContract.mockResolvedValue({ ok: true });
  store.updateContractDates.mockResolvedValue({ ok: true, before: { starts_on: "2025-01-01", ends_on: null } });
});

describe("without people.pay", () => {
  it("every action refuses before it touches a contract", async () => {
    holds = ["org.people"];
    const answers = [
      await startContractPdf(MEMBER),
      await readContractPdf(MEMBER, "p.pdf"),
      await discardContractPdf(MEMBER, "p.pdf"),
      await saveContractPdf(MEMBER, form({ replaces: OLD })),
      await saveContractDates(MEMBER, OLD, form({})),
      await deleteContract(MEMBER, OLD),
    ];
    expect(answers.every((a) => !a.ok)).toBe(true);
    for (const call of Object.values(store)) expect(call).not.toHaveBeenCalled();
    expect(audit).not.toHaveBeenCalled();
  });
});

describe("saveContractPdf", () => {
  it("leaves every other contract alone when it replaces none", async () => {
    expect((await saveContractPdf(MEMBER, form({}))).ok).toBe(true);
    expect(store.archiveContract).not.toHaveBeenCalled();
  });

  it("archives the replaced contract once the new one is on file", async () => {
    expect(await saveContractPdf(MEMBER, form({ replaces: OLD }))).toEqual({ ok: true, note: undefined });
    expect(store.archiveContract).toHaveBeenCalledWith(MEMBER, OLD, "p1");
    expect(store.saveContract.mock.invocationCallOrder[0]).toBeLessThan(store.archiveContract.mock.invocationCallOrder[0]);
    expect(audit.mock.calls.map(([row]) => [row.operation, row.recordId])).toEqual([["insert", "new"], ["archive", OLD]]);
  });

  it("keeps the old contract when the new one does not save", async () => {
    store.saveContract.mockResolvedValue({ ok: false, error: "down" });
    expect((await saveContractPdf(MEMBER, form({ replaces: OLD }))).ok).toBe(false);
    expect(store.archiveContract).not.toHaveBeenCalled();
  });

  it("says so when the old contract is still listed", async () => {
    store.archiveContract.mockResolvedValue({ ok: false, gone: false, error: "down" });
    expect(await saveContractPdf(MEMBER, form({ replaces: OLD }))).toMatchObject({ ok: true, note: expect.stringMatching(/still listed/) });
  });

  it("does not ask for a delete when the old contract was already off the list", async () => {
    store.archiveContract.mockResolvedValue({ ok: false, gone: true, error: "No longer on file." });
    expect(await saveContractPdf(MEMBER, form({ replaces: OLD }))).toMatchObject({ ok: true, note: expect.stringMatching(/already off the list/) });
  });

  it("refuses a contract id that is not one before anything is saved", async () => {
    expect((await saveContractPdf(MEMBER, form({ replaces: "old" }))).ok).toBe(false);
    expect((await saveContractDates(MEMBER, "old", form({}))).ok).toBe(false);
    expect((await deleteContract(MEMBER, "old")).ok).toBe(false);
    for (const call of Object.values(store)) expect(call).not.toHaveBeenCalled();
    expect(audit).not.toHaveBeenCalled();
  });
});

describe("saveContractDates and deleteContract", () => {
  it("records the dates before and after a correction", async () => {
    expect((await saveContractDates(MEMBER, OLD, form({}))).ok).toBe(true);
    expect(audit).toHaveBeenCalledWith(
      expect.objectContaining({ operation: "update", recordId: OLD, oldData: { starts_on: "2025-01-01", ends_on: null }, newData: { starts_on: "2026-01-01", ends_on: null } }),
    );
  });

  it("refuses dates that do not hold together before it writes", async () => {
    const backwards = { open_ended: "", ends_on: "2025-12-31" };
    expect(await saveContractDates(MEMBER, OLD, form(backwards))).toEqual({ ok: false, error: "The end date is before the start date." });
    expect(await saveContractPdf(MEMBER, form(backwards))).toEqual({ ok: false, error: "The end date is before the start date." });
    expect(store.updateContractDates).not.toHaveBeenCalled();
    expect(store.saveContract).not.toHaveBeenCalled();
  });

  it("records a delete, and nothing when it fails", async () => {
    expect((await deleteContract(MEMBER, OLD)).ok).toBe(true);
    expect(audit).toHaveBeenCalledTimes(1);
    store.archiveContract.mockResolvedValue({ ok: false, gone: true, error: "No longer on file." });
    expect(await deleteContract(MEMBER, OLD)).toEqual({ ok: false, error: "No longer on file." });
    expect(audit).toHaveBeenCalledTimes(1);
  });
});
