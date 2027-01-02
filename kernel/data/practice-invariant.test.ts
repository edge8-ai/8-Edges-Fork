import { beforeEach, describe, expect, it, vi } from "vitest";

const answer = vi.hoisted(() => ({ now: { data: [] as string[] | null, error: null as { message: string } | null } }));
const rpc = vi.hoisted(() => vi.fn(async () => answer.now));
vi.mock("@/kernel/data/supabase", () => ({ companyOsUntyped: { rpc } }));

const { practiceRowsAreHeldApart } = await import("./practice-invariant");
const check = () => practiceRowsAreHeldApart().check(new Date("2030-05-21T01:00:00Z"));

beforeEach(() => {
  answer.now = { data: [], error: null };
});

describe("practiceRowsAreHeldApart", () => {
  it("asks the database's own check, and is well when it names nothing", async () => {
    expect(await check()).toEqual({ ok: true, detail: "nothing wrong" });
    expect(rpc).toHaveBeenCalledWith("practice_check");
  });

  it("names what is wrong", async () => {
    answer.now = { data: ["replenishment_runs: 1 real row(s) carry a practice id"], error: null };
    expect(await check()).toEqual({ ok: false, detail: "1 problem: replenishment_runs: 1 real row(s) carry a practice id" });
  });

  it("does not call a check it could not run well", async () => {
    answer.now = { data: null, error: { message: "connection lost" } };
    await expect(check()).rejects.toThrow(/connection lost/);
  });
});
