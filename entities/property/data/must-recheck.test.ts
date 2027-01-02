import { beforeEach, describe, expect, it, vi } from "vitest";
import { mustRow } from "../lib/__fixtures__/must";
import { builderFor, calls, resetFake, script } from "@/kernel/data/testing/fake-company-os";

const { syncNow } = vi.hoisted(() => ({ syncNow: vi.fn() }));
vi.mock("@/kernel/data/supabase", () => ({ companyOsUntyped: { from: (t: string) => builderFor(t) } }));
vi.mock("./run", () => ({ syncNow }));

import { RECHECK_MS, recheckItem, recheckMustCard, recheckMustDo } from "./must-recheck";

const NOTICE = { id: "arrears:t-1:2026-11-01", rule: "arrears" as const, stage: 1 };
const REPORT = { id: "inspection_report:i-1", rule: "inspection_report" as const, stage: 1 };
const listed = (over: Parameters<typeof mustRow>[1] = {}) => script("property_must_do", { data: [mustRow(NOTICE.id, over)] });
const cleared = () => script("property_must_do", { data: [] });
const yes = async () => true;

beforeEach(() => {
  resetFake();
  syncNow.mockReset();
});

describe("recheckMustDo", () => {
  it("confirms when the system was read and the must do is no longer due at its stage", async () => {
    const read = vi.fn(yes);
    cleared();
    expect(await recheckMustDo(NOTICE, { read })).toBe("confirmed");
    expect(read).toHaveBeenCalledWith("tasks", RECHECK_MS);
    expect(calls[0].filters).toEqual([["eq", "must_id", NOTICE.id], ["eq", "stage", 1]]);
  });

  it("says still open while it is due, and confirms once it only waits for its next step", async () => {
    listed();
    expect(await recheckMustDo(NOTICE, { read: yes })).toBe("still-open");
    listed({ state: "waiting" });
    expect(await recheckMustDo(NOTICE, { read: yes })).toBe("confirmed");
  });

  it("leaves an inspection's report to the next sync, asking nothing", async () => {
    const read = vi.fn(yes);
    expect(await recheckMustDo(REPORT, { read })).toBe("clears-at-sync");
    expect(read).not.toHaveBeenCalled();
    expect(calls).toEqual([]);
  });

  it("waits for the next sync when the read did not finish, and does not look the must do up", async () => {
    expect(await recheckMustDo(NOTICE, { read: async () => false })).toBe("waits-for-sync");
    expect(calls).toEqual([]);
  });

  it("waits for the next sync when the read or the look-up fails, and says so in the log", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(await recheckMustDo(NOTICE, { read: () => Promise.reject(new Error("503")) })).toBe("waits-for-sync");
    expect(logged).toHaveBeenCalledWith("[property] recheck", "503");
    script("property_must_do", { error: { message: "timeout" } });
    expect(await recheckMustDo(NOTICE, { read: yes })).toBe("waits-for-sync");
    logged.mockRestore();
  });

  it("answers within its time when the system hangs", async () => {
    expect(await recheckMustDo(NOTICE, { read: () => new Promise<boolean>(() => undefined), ms: 20 })).toBe("waits-for-sync");
  });
});

describe("asking the system itself", () => {
  it("counts only a read that ran, finished and failed nowhere", async () => {
    const answer = async (out: unknown) => {
      syncNow.mockResolvedValue(out);
      return recheckMustDo(NOTICE);
    };
    expect(await answer({ skipped: "another run is going" })).toBe("waits-for-sync");
    expect(await answer({ sync: { failures: ["tasks: 503"], resourcesDone: 1 } })).toBe("waits-for-sync");
    expect(await answer({ sync: { failures: [], resourcesDone: 0 } })).toBe("waits-for-sync");
    expect(calls).toEqual([]);
    cleared();
    expect(await answer({ sync: { failures: [], resourcesDone: 1 } })).toBe("confirmed");
    expect(syncNow).toHaveBeenLastCalledWith(["tasks"], RECHECK_MS);
  });
});

describe("recheckMustCard", () => {
  it("says still open while the must do is listed at its stage in any state: its card stands for it in every one", async () => {
    listed({ state: "paused" });
    expect(await recheckMustCard(NOTICE, { read: yes })).toBe("still-open");
    cleared();
    expect(await recheckMustCard(NOTICE, { read: yes })).toBe("confirmed");
  });

  it("leaves an inspection's report to the next sync", async () => {
    expect(await recheckMustCard(REPORT, { read: yes })).toBe("clears-at-sync");
  });
});

describe("recheckItem", () => {
  it("reads jobs for a job, and confirms once the item has left the lists", async () => {
    const read = vi.fn(yes);
    script("property_items", { data: [] });
    expect(await recheckItem({ id: "job:j-1", kind: "job" }, { read })).toBe("confirmed");
    expect(read).toHaveBeenCalledWith("jobs", RECHECK_MS);
    expect(calls[0].filters).toEqual([["eq", "item_id", "job:j-1"]]);
  });

  it("reads tasks for a task, and says still open while the lists have it", async () => {
    const read = vi.fn(yes);
    script("property_items", { data: [{ item_id: "task:k-1" }] });
    expect(await recheckItem({ id: "task:k-1", kind: "task" }, { read })).toBe("still-open");
    expect(read).toHaveBeenCalledWith("tasks", RECHECK_MS);
  });

  it("asks nothing about an inspection, or about a kind with nothing to tick", async () => {
    const read = vi.fn(yes);
    expect(await recheckItem({ id: "inspection:i-1", kind: "inspection" }, { read })).toBe("clears-at-sync");
    expect(await recheckItem({ id: "arrears:t-1", kind: "arrears" }, { read })).toBe("clears-at-sync");
    expect(read).not.toHaveBeenCalled();
  });
});
