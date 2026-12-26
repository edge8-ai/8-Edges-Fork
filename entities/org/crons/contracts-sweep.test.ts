import { beforeEach, describe, expect, it, vi } from "vitest";
import { calls, fakeSupabase, resetFake, script, scriptStorage, storageCalls } from "@/kernel/data/testing/fake-company-os";

// The employment-contracts bucket's daily sweep (T1.110). It deletes a PDF only
// when it is older than a day and no contract row names it, an archived row
// included, and deletes nothing when a read fails or when there are more than
// it may take in one night.
vi.mock("@/kernel/data/supabase", () => fakeSupabase());
// The real outcome rule (Y.13) decides the response; only the bearer and run row are stubbed.
vi.mock("@/kernel/audit/routine-runs", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/kernel/audit/routine-runs")>()),
  withRoutineRun: (_id: string, req: Request, handler: (req: Request) => Promise<Response>) => handler(req),
}));

const { GET } = await import("./contracts-sweep");
const run = async () => {
  const res = await GET(new Request("https://os.example/api/cron/contracts-sweep/"));
  return (await res.json()) as Record<string, unknown> & { failed: string[] };
};
const removes = () => storageCalls.filter((c) => c.op === "remove").map((c) => c.args[0]);

const TABLE = "team_member_contracts_sensitive";
const MEMBER = "11111111-1111-4111-8111-111111111111";
const id = (n: number) => `33333333-3333-4333-8333-${String(n).padStart(12, "0")}`;
const pathOf = (n: number) => `member/${MEMBER}/${id(n)}.pdf`;
const OLD = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString();
const NEW = new Date(Date.now() - 60 * 60 * 1000).toISOString();
const folder = (name: string) => ({ name, id: null });
const file = (name: string, created_at: string | null = OLD) => ({ name, id: `id-${name}`, created_at });

beforeEach(() => {
  resetFake();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("the contract sweep", () => {
  it("deletes only an old PDF that no contract names", async () => {
    scriptStorage(
      "list",
      { data: [folder(MEMBER)] },
      { data: [file(`${id(1)}.pdf`), file(`${id(2)}.pdf`), file(`${id(3)}.pdf`, NEW), file(`${id(4)}.pdf`, null), file("notes.txt")] },
    );
    script(TABLE, { data: [{ storage_path: pathOf(1) }] }, { data: null });
    scriptStorage("remove", { data: [] });

    const body = await run();

    expect(removes()).toEqual([[pathOf(2)]]);
    expect(body).toMatchObject({ status: "ok", stored: 4, unsaved: 1, removed: 1, failed: [] });
    // Neither read may leave archived contracts out: their PDFs are kept too.
    expect(calls.flatMap((c) => c.filters).map((f) => f[1])).not.toContain("archived_at");
  });

  it("keeps a contract that was saved while the sweep ran", async () => {
    scriptStorage("list", { data: [folder(MEMBER)] }, { data: [file(`${id(1)}.pdf`)] });
    script(TABLE, { data: [] }, { data: { id: "c1" } });
    await run();
    expect(removes()).toEqual([]);
  });

  it("deletes nothing when the bucket or the contracts cannot be read", async () => {
    scriptStorage("list", { error: { message: "down" } });
    expect((await run()).failed).toHaveLength(1);
    scriptStorage("list", { data: [folder(MEMBER)] }, { data: [file(`${id(1)}.pdf`)] });
    script(TABLE, { error: { message: "down" } });
    expect((await run()).failed).toHaveLength(1);
    expect(removes()).toEqual([]);
  });

  it("deletes nothing when more than twenty are unsaved", async () => {
    scriptStorage("list", { data: [folder(MEMBER)] }, { data: Array.from({ length: 21 }, (_, n) => file(`${id(n)}.pdf`)) });
    script(TABLE, { data: [] });
    expect((await run()).failed[0]).toMatch(/^21 unsaved contracts/);
    expect(removes()).toEqual([]);
  });
});
