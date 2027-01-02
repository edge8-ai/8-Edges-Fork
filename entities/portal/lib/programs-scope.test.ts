import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetFake, scriptStorage, storageCalls } from "@/kernel/data/testing/fake-company-os";

// A client's AI programs, their plans and their files, and never another
// client's (I2.332.3). The fake applies the filters, so a dropped one answers
// the other client's row and fails.
vi.mock("@/kernel/data/supabase", async () => (await import("./testing/scoped-tables")).scopedSupabase());
// client-programs' own questions stay real, running on the fake above.
vi.mock("@/entities/client-programs", async () => ({
  ...(await vi.importActual<typeof import("@/entities/client-programs/lib/programs")>("@/entities/client-programs/lib/programs")),
  ...(await vi.importActual<typeof import("@/entities/client-programs/lib/program-scope")>("@/entities/client-programs/lib/program-scope")),
  ...(await vi.importActual<typeof import("@/entities/client-programs/lib/client-documents")>("@/entities/client-programs/lib/client-documents")),
}));
vi.mock("@/entities/boards", () => ({
  ensureProgramBoard: vi.fn(async () => ({ ok: true })),
  liveBoardsOfCompanies: vi.fn(async () => ({ data: null, error: { message: "connection reset" } })),
}));
// Answers both clients' programs whoever asks, which a real caller never gets:
// what follows must not depend on this list being right.
vi.mock("./hub-program", () => ({
  listProgramSummaries: async () => ["pr-acme", "pr-bolt"].map((id) => ({ id, name: id, status: "active", repos: [] })),
}));

import { getPlanBriefForActor, getProgramForActor, listProgramsForActor, recordProgramDocument, signedDocumentDownload, signedProgramUpload } from "./ai-programs";
import { assertInScope, insertProgramPlan, portalRead } from "./data";
import { listHubBoardsForActor, listPortalProgramSummaries } from "./program-hub";
import { actorOf, fail, resetTables, writes } from "./testing/scoped-tables";

const acme = actorOf("p-acme", { acme: "admin" });
const bolt = actorOf("p-bolt", { bolt: "admin" });
const viewer = actorOf("p-viewer", { acme: "viewer" });

const program = (company: string) => ({ id: `pr-${company}`, company_id: company, name: `${company} program`, status: "active", created_at: "2026-12-01" });
const plan = (company: string) => ({
  id: `plan-${company}`, ai_program_id: `pr-${company}`, title: "Plan", method: "chat", created_at: "2026-12-01",
  brief_html: `<p>What ${company} wants from its first program.</p>`,
  ai_programs: { company_id: company },
});
const document = (company: string) => ({
  id: `doc-${company}`, company_id: company, ai_program_id: `pr-${company}`, filename: `${company}.pdf`, url: null, size_bytes: 1, uploaded_by: null,
  storage_path: `company/${company}/program/pr-${company}/${company}.pdf`, created_at: "2026-12-01",
});
const upload = (path: string, programId = "pr-acme") => ({ programId, path, filename: "a.pdf", sizeBytes: 1 });
const OWN_PATH = "company/acme/program/pr-acme/x-a.pdf";

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  resetFake();
  resetTables({
    ai_programs: [program("acme"), program("bolt")],
    program_plans: [plan("acme"), plan("bolt")],
    program_documents: [document("acme"), document("bolt")],
  });
});

describe("a client's programs", () => {
  it("come with their own plans and documents, and another client's do not come at all", async () => {
    const list = await listProgramsForActor(acme);
    expect(list.map((p) => [p.id, p.plans.map((x) => x.id), p.documents.map((x) => x.id)])).toEqual([["pr-acme", ["plan-acme"], ["doc-acme"]]]);
    expect(await getProgramForActor(acme, "pr-bolt")).toBeNull();
  });

  it.each(["ai_programs", "program_plans", "program_documents"])("raise when %s cannot be read, rather than showing none", async (table) => {
    fail(table);
    await expect(listProgramsForActor(acme)).rejects.toThrow("read failed");
  });
});

describe("a program's plan", () => {
  it("is read only by the client whose program it is, whatever id is asked for", async () => {
    expect(await getPlanBriefForActor(acme, "plan-acme")).toContain("What acme wants");
    expect(await getPlanBriefForActor(acme, "plan-bolt")).toBeNull();
    expect(await getPlanBriefForActor(bolt, "plan-acme")).toBeNull();
    const { data } = await portalRead(acme, "program_plans", "id");
    expect((data as unknown as { id: string }[]).map((r) => r.id)).toEqual(["plan-acme"]);
  });

  it("stays the client's own when the caller joins the program itself", async () => {
    const { data } = await portalRead(acme, "program_plans", "id, ai_programs(name)");
    expect((data as unknown as { id: string }[]).map((r) => r.id)).toEqual(["plan-acme"]);
  });

  it("is in scope through its program", async () => {
    expect(await assertInScope(acme, "program_plans", "plan-acme")).toBe("acme");
    expect(await assertInScope(acme, "program_plans", "plan-bolt")).toBeNull();
  });

  it("describes a program on the home page only when it is the client's own", async () => {
    const rows = await listPortalProgramSummaries(acme, null);
    expect(rows.map((r) => [r.id, r.description])).toEqual([["pr-acme", "What acme wants from its first program."], ["pr-bolt", null]]);
  });

  it("is added only to a program of the client's own", async () => {
    const row = { title: "Plan", method: "chat", brief_html: null, created_by: "p-acme@client.test" };
    expect((await insertProgramPlan(acme, { ...row, ai_program_id: "pr-bolt" })).error).not.toBeNull();
    expect(writes).toEqual([]);
    expect((await insertProgramPlan(acme, { ...row, ai_program_id: "pr-acme" })).error).toBeNull();
    expect(writes.map((w) => [w.table, w.row.ai_program_id])).toEqual([["program_plans", "pr-acme"]]);
  });

  it("raises when it cannot be read, rather than saying there is none", async () => {
    fail("program_plans");
    await expect(getPlanBriefForActor(acme, "plan-acme")).rejects.toThrow("plan brief");
    await expect(listPortalProgramSummaries(acme, null)).rejects.toThrow("program briefs");
  });
});

describe("a program's boards", () => {
  it("raise when they cannot be read, rather than showing none", async () => {
    await expect(listHubBoardsForActor(acme)).rejects.toThrow("program boards");
  });
});

describe("a program's files", () => {
  it("are opened only by the client they belong to", async () => {
    scriptStorage("createSignedUrl", { data: { signedUrl: "https://storage.test/get" } });
    expect(await signedDocumentDownload(acme, "doc-acme")).toEqual({ ok: true, url: "https://storage.test/get", filename: "acme.pdf" });
    expect(storageCalls.map((c) => c.args[0])).toEqual(["company/acme/program/pr-acme/acme.pdf"]);
    storageCalls.length = 0;
    expect(await signedDocumentDownload(acme, "doc-bolt")).toEqual({ ok: false, error: "Not found." });
    expect(storageCalls).toEqual([]);
  });

  it("are uploaded only under the client's own program, by someone who may contribute", async () => {
    scriptStorage("createSignedUploadUrl", { data: { signedUrl: "https://storage.test/put" } });
    expect(await signedProgramUpload(acme, { programId: "pr-acme", filename: "../a b.pdf" })).toMatchObject({
      ok: true,
      path: expect.stringMatching(/^company\/acme\/program\/pr-acme\/[0-9a-f-]{36}-a_b\.pdf$/),
    });
    storageCalls.length = 0;
    expect(await signedProgramUpload(acme, { programId: "pr-bolt", filename: "a.pdf" })).toMatchObject({ ok: false });
    expect(await signedProgramUpload(viewer, { programId: "pr-acme", filename: "a.pdf" })).toMatchObject({ ok: false });
    expect(storageCalls).toEqual([]);
  });

  it("are recorded under the client's own program", async () => {
    expect(await recordProgramDocument(acme, upload(OWN_PATH))).toEqual({ ok: true });
    expect(writes.map((w) => w.row)).toEqual([expect.objectContaining({ company_id: "acme", ai_program_id: "pr-acme", storage_path: OWN_PATH })]);
    expect(storageCalls).toEqual([]);
  });

  // The path is whatever the browser sent. A refusal used to delete the file it
  // named, so a made-up program id could delete another client's file.
  it.each([
    ["a program that is not theirs", upload("company/bolt/program/pr-bolt/bolt.pdf", "pr-bolt")],
    ["a program that does not exist", upload("company/bolt/program/pr-bolt/bolt.pdf", "pr-none")],
    ["another client's path under their own program", upload("company/bolt/program/pr-bolt/bolt.pdf")],
    ["the path of another program of their own company", upload("company/acme/program/pr-other/x-a.pdf")],
  ])("are neither recorded nor deleted for %s", async (_name, input) => {
    expect(await recordProgramDocument(acme, input)).toMatchObject({ ok: false });
    expect(writes).toEqual([]);
    expect(storageCalls).toEqual([]);
  });

  it("are not recorded by somebody who may only look", async () => {
    expect(await recordProgramDocument(viewer, upload(OWN_PATH))).toMatchObject({ ok: false });
    expect(writes).toEqual([]);
    expect(storageCalls).toEqual([]);
  });

  it("are kept when the same upload is recorded twice, and cleared away when the record cannot be saved", async () => {
    fail("program_documents", { message: "duplicate key", code: "23505" });
    expect(await recordProgramDocument(acme, upload(OWN_PATH))).toMatchObject({ ok: false });
    expect(storageCalls).toEqual([]);
    fail("program_documents");
    scriptStorage("remove", { data: [] });
    expect(await recordProgramDocument(acme, upload(OWN_PATH))).toMatchObject({ ok: false });
    expect(storageCalls.map((c) => [c.op, c.args[0]])).toEqual([["remove", [OWN_PATH]]]);
  });
});
