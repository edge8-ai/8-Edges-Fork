import { beforeEach, describe, expect, it, vi } from "vitest";
import { calls, fakeSupabase, resetFake, script, scriptStorage, storageCalls } from "@/kernel/data/testing/fake-company-os";

// The contract store's rules (T1.107): a path the browser hands back counts
// only when it is one given out for that team member, what storage holds must
// be a PDF, a contract on file is never discarded, and only a holder of
// people.pay opens one, beside the person it is with, who opens their own.
vi.mock("@/kernel/data/supabase", () => fakeSupabase());

import {
  archiveContract,
  contractBytes,
  discardContractUpload,
  isContractPathOf,
  listContracts,
  openContractPdf,
  openOwnContractPdf,
  ownContracts,
  saveContract,
  startContractUpload,
  updateContractDates,
} from "./contracts";

const TABLE = "team_member_contracts_sensitive";
const MEMBER = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const FILE = "33333333-3333-4333-8333-333333333333";
const PATH = `member/${MEMBER}/${FILE}.pdf`;
const CONTRACT = "44444444-4444-4444-8444-444444444444";
const PDF = new TextEncoder().encode("%PDF-1.7 signed");
const blob = (bytes: Uint8Array) => ({ arrayBuffer: async () => bytes.slice().buffer });
const holding = (...atoms: string[]) => ({ may: (atom: string) => atoms.includes(atom) }) as never;

beforeEach(() => {
  resetFake();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("isContractPathOf", () => {
  it("takes a path under that team member's own folder only", () => {
    expect(isContractPathOf(MEMBER, PATH)).toBe(true);
    expect(isContractPathOf(OTHER, PATH)).toBe(false);
    expect(isContractPathOf(MEMBER, `member/${MEMBER}/../${OTHER}/${FILE}.pdf`)).toBe(false);
    expect(isContractPathOf(MEMBER, `${PATH}/more`)).toBe(false);
    expect(isContractPathOf(MEMBER, "")).toBe(false);
  });
});

describe("startContractUpload", () => {
  it("gives a one-time URL for a new path in the team member's folder", async () => {
    scriptStorage("createSignedUploadUrl", { data: { signedUrl: "https://put" } });
    const slot = await startContractUpload(MEMBER);
    expect(slot).toMatchObject({ ok: true, signedUrl: "https://put" });
    expect(slot.ok && isContractPathOf(MEMBER, slot.path)).toBe(true);
    expect(storageCalls[0].bucket).toBe("employment-contracts");
  });

  it("refuses an id that is not one, before storage is asked", async () => {
    expect((await startContractUpload("../x")).ok).toBe(false);
    expect(storageCalls).toHaveLength(0);
  });
});

describe("contractBytes", () => {
  it("reads the uploaded PDF back", async () => {
    scriptStorage("download", { data: blob(PDF) });
    expect(await contractBytes(MEMBER, PATH)).toEqual({ ok: true, bytes: PDF });
  });

  it("refuses another team member's path without reading it", async () => {
    expect((await contractBytes(OTHER, PATH)).ok).toBe(false);
    expect(storageCalls).toHaveLength(0);
  });

  it("refuses a file that is not a PDF, and one that never arrived", async () => {
    scriptStorage("download", { data: blob(new TextEncoder().encode("<html>")) }, { error: { message: "not found" } });
    expect((await contractBytes(MEMBER, PATH)).ok).toBe(false);
    expect((await contractBytes(MEMBER, PATH)).ok).toBe(false);
  });
});

describe("discardContractUpload", () => {
  it("removes an upload no contract names", async () => {
    script(TABLE, { data: null });
    scriptStorage("remove", { data: [] });
    expect((await discardContractUpload(MEMBER, PATH)).ok).toBe(true);
    expect(storageCalls.map((c) => c.args[0])).toEqual([[PATH]]);
  });

  it("keeps a contract on file, and keeps the file when the rows cannot be read", async () => {
    script(TABLE, { data: { id: "c1" } }, { error: { message: "down" } });
    expect((await discardContractUpload(MEMBER, PATH)).ok).toBe(false);
    expect((await discardContractUpload(MEMBER, PATH)).ok).toBe(false);
    expect(storageCalls).toHaveLength(0);
  });
});

describe("saveContract", () => {
  it("writes the row with the hash and size of the stored bytes", async () => {
    script(TABLE, { data: { id: "c1" } });
    const saved = await saveContract({
      teamMemberId: MEMBER, filename: " ", path: PATH, bytes: PDF, startsOn: "2026-01-01", endsOn: null, datesRead: null, uploadedBy: null,
    });
    expect(saved).toEqual({ ok: true, id: "c1" });
    const row = calls.find((c) => c.ops[0] === "insert")?.payloads[0] as Record<string, unknown>;
    expect(row).toMatchObject({ storage_path: PATH, size_bytes: PDF.byteLength, filename: "contract.pdf", ends_on: null });
    expect(row.sha256).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("listContracts", () => {
  it("orders by start and then by upload, so a corrected copy comes first", async () => {
    script(TABLE, { data: [] });
    await listContracts(MEMBER);
    expect(calls[0].ops.filter((op) => op === "order")).toHaveLength(2);
  });
});

describe("openContractPdf", () => {
  it("signs nothing for a reader without people.pay", async () => {
    expect((await openContractPdf(null, MEMBER, CONTRACT)).ok).toBe(false);
    expect((await openContractPdf(holding("org.people"), MEMBER, CONTRACT)).ok).toBe(false);
    expect(calls).toHaveLength(0);
    expect(storageCalls).toHaveLength(0);
  });

  it("signs a one-minute link to a contract of the team member in the path", async () => {
    script(TABLE, { data: { storage_path: PATH } });
    scriptStorage("createSignedUrl", { data: { signedUrl: "https://open" } });
    expect(await openContractPdf(holding("people.pay"), MEMBER, CONTRACT)).toEqual({ ok: true, url: "https://open" });
    expect(calls[0].filters).toContainEqual(["eq", "team_member_id", MEMBER]);
    expect(storageCalls[0].args).toEqual([PATH, 60]);
  });

  it("tells a contract that is not there from one that could not be read or signed", async () => {
    const pay = holding("people.pay");
    vi.mocked(console.error).mockClear();
    script(TABLE, { data: null }, { error: { message: "down" } }, { data: { storage_path: PATH } });
    scriptStorage("createSignedUrl", { error: { message: "down" } });
    expect(await openContractPdf(pay, MEMBER, CONTRACT)).toEqual({ ok: false, missing: true });
    expect(console.error).not.toHaveBeenCalled();
    expect(await openContractPdf(pay, MEMBER, CONTRACT)).toEqual({ ok: false, missing: false });
    expect(await openContractPdf(pay, MEMBER, CONTRACT)).toEqual({ ok: false, missing: false });
    expect(console.error).toHaveBeenCalledTimes(2);
  });

  it("finds nothing for an id that is not one, without asking the database", async () => {
    expect(await openContractPdf(holding("people.pay"), MEMBER, "../x")).toEqual({ ok: false, missing: true });
    expect(calls).toHaveLength(0);
  });
});

describe("a person's own contracts", () => {
  const ME = { personId: "55555555-5555-4555-8555-555555555555" };
  const EARLIER = "66666666-6666-4666-8666-666666666666";
  const own = (id: string) => ({ id, person_id: ME.personId });
  const contractReads = () => calls.filter((c) => c.table === TABLE);
  const listed = (id: string, starts_on: string, created_at: string) => ({ id, filename: `${id}.pdf`, starts_on, ends_on: null, created_at });

  it("reads and opens only the contracts of the person who is signed in", async () => {
    script("team_members", { data: [own(MEMBER)] }, { data: [own(MEMBER)] });
    script(TABLE, { data: [] }, { data: { storage_path: PATH } });
    scriptStorage("createSignedUrl", { data: { signedUrl: "https://open" } });
    await ownContracts(ME);
    expect(await openOwnContractPdf(ME, CONTRACT)).toEqual({ ok: true, url: "https://open" });
    for (const call of calls.filter((c) => c.table === "team_members")) expect(call.filters).toContainEqual(["in", "person_id", [ME.personId]]);
    expect(contractReads()).toHaveLength(2);
    for (const call of contractReads()) expect(call.filters).toContainEqual(["eq", "team_member_id", MEMBER]);
  });

  it("includes the contracts of an earlier time on the team, newest start first", async () => {
    script("team_members", { data: [own(EARLIER), own(MEMBER)] }, { data: [own(MEMBER), own(EARLIER)] });
    script(
      TABLE,
      { data: [listed("first", "2023-01-01", "2023-01-02T00:00:00Z")] },
      { data: [listed("corrected", "2026-01-01", "2026-01-09T00:00:00Z"), listed("again", "2026-01-01", "2026-01-02T00:00:00Z")] },
      { data: null },
      { data: { storage_path: PATH } },
    );
    scriptStorage("createSignedUrl", { data: { signedUrl: "https://open" } });
    expect((await ownContracts(ME)).map((c) => c.id)).toEqual(["corrected", "again", "first"]);
    expect(await openOwnContractPdf(ME, CONTRACT)).toEqual({ ok: true, url: "https://open" });
    expect(contractReads().at(-1)?.filters).toContainEqual(["eq", "team_member_id", EARLIER]);
  });

  it("signs nothing for another person's contract, or a deleted one", async () => {
    // The row exists, but not for this person, so the filtered read finds none.
    script("team_members", { data: [own(OTHER)] });
    script(TABLE, { data: null });
    expect(await openOwnContractPdf(ME, CONTRACT)).toEqual({ ok: false, missing: true });
    expect(contractReads()[0].filters).toContainEqual(["eq", "team_member_id", OTHER]);
    expect(contractReads()[0].filters).toContainEqual(["is", "archived_at", null]);
    expect(storageCalls).toHaveLength(0);
  });

  it("raises when whose rows they are cannot be read, and never answers with an empty list", async () => {
    script("team_members", { error: { message: "down" } }, { error: { message: "down" } });
    await expect(ownContracts(ME)).rejects.toThrow();
    await expect(openOwnContractPdf(ME, CONTRACT)).rejects.toThrow();
  });
});

describe("updateContractDates", () => {
  const dates = { starts_on: "2026-01-01", ends_on: null };

  it("changes the dates only, and gives back what they were", async () => {
    const before = { starts_on: "2025-01-01", ends_on: "2025-12-31" };
    script(TABLE, { data: before }, { data: { id: "c1" } });
    expect(await updateContractDates(MEMBER, "c1", dates)).toEqual({ ok: true, before });
    expect(calls.find((c) => c.ops[0] === "update")?.payloads[0]).toEqual(dates);
    for (const call of calls) expect(call.filters).toContainEqual(["eq", "team_member_id", MEMBER]);
  });

  it("writes nothing when the contract is gone or cannot be read", async () => {
    script(TABLE, { data: null }, { error: { message: "down" } });
    expect((await updateContractDates(MEMBER, "c1", dates)).ok).toBe(false);
    expect((await updateContractDates(MEMBER, "c1", dates)).ok).toBe(false);
    expect(calls.some((c) => c.ops[0] === "update")).toBe(false);
  });
});

describe("archiveContract", () => {
  it("archives the row and leaves the PDF in storage", async () => {
    script(TABLE, { data: { id: "c1" } });
    expect(await archiveContract(MEMBER, "c1", "p1")).toEqual({ ok: true });
    expect(calls[0].ops[0]).toBe("update");
    expect(calls[0].payloads[0]).toMatchObject({ archived_at: expect.any(String), archived_by: "p1" });
    expect(calls[0].filters).toContainEqual(["eq", "team_member_id", MEMBER]);
    expect(storageCalls).toHaveLength(0);
  });

  it("tells a contract that is not on this team member's file from a write that failed", async () => {
    script(TABLE, { data: null }, { error: { message: "down" } });
    expect(await archiveContract(OTHER, "c1", "p1")).toMatchObject({ ok: false, gone: true });
    expect(await archiveContract(MEMBER, "c1", "p1")).toMatchObject({ ok: false, gone: false });
  });
});
