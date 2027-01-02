import { describe, expect, it, vi } from "vitest";
import { propertyMe } from "../adapters/propertyme";
import { SLOTS, checkOpenRecords, inSlot, slotAt, type OpenCheckDeps } from "./open-check";
import type { Fetched } from "./source";

// The system's answers, as a reader returns them.
const FOUND: Fetched<unknown> = { ok: true, data: {} };
const NOT_FOUND: Fetched<unknown> = { ok: false, error: "HTTP 404", status: 404, retryable: false };
const SERVER_ERROR: Fetched<unknown> = { ok: false, error: "HTTP 500", status: 500, retryable: true };
type Get = (path: string) => Promise<Fetched<unknown>>;

// Invented ids; none are a real system's.
const ids = (prefix: string, n: number) => Array.from({ length: n }, (_, i) => `${prefix}-${String(i).padStart(4, "0")}`);
const at = (hhmm: string) => new Date(`2026-11-06T${hhmm}:00Z`);

function deps(over: Partial<OpenCheckDeps> = {}): OpenCheckDeps {
  return {
    openIds: vi.fn(async (table) => (table === "property_tasks" ? ids("t", 200) : table === "property_jobs" ? ids("j", 100) : ids("i", 50))),
    get: vi.fn<Get>(async () => FOUND),
    markGone: vi.fn(async () => {}),
    now: at("10:00"),
    deadline: Date.now() + 60_000,
    record: propertyMe.record,
    ...over,
  };
}

describe("slotAt", () => {
  it("numbers the day's runs from midnight, one every 15 minutes", () => {
    expect(slotAt(at("00:00"))).toBe(0);
    expect(slotAt(at("00:16"))).toBe(1);
    expect(slotAt(at("23:45"))).toBe(SLOTS - 1);
  });
});

describe("inSlot", () => {
  it("puts every id in exactly one slot, so a day's runs ask about each open record once", () => {
    const all = ids("x", 2000);
    const counts = Array.from({ length: SLOTS }, (_, s) => all.filter((id) => inSlot(id, s)).length);
    expect(counts.reduce((a, b) => a + b, 0)).toBe(2000);
    // Spread evenly enough that no run gets a big share.
    expect(Math.max(...counts)).toBeLessThan(45);
  });
});

describe("checkOpenRecords", () => {
  it("asks the system about this run's share of open tasks, jobs and inspections, each by its own endpoint", async () => {
    const d = deps();
    const out = await checkOpenRecords(d);
    const paths = (d.get as ReturnType<typeof vi.fn>).mock.calls.map((c) => c[0] as string);
    expect(paths.length).toBe(out.checked);
    expect(out.checked).toBeGreaterThan(0);
    expect(out.checked).toBeLessThan(350 / 20);
    expect(paths.every((p) => /^\/v1\/tasks\/t-|^\/v2\/jobtasks\/j-|^\/v1\/inspections\/i-/.test(p))).toBe(true);
  });

  it("counts a record as gone only after the system answers 404 twice, and marks it", async () => {
    const target = ids("t", 200).find((id) => inSlot(id, slotAt(at("10:00"))))!;
    const get = vi.fn<Get>(async (path) => (path === `/v1/tasks/${target}` ? NOT_FOUND : FOUND));
    const d = deps({ get });
    const out = await checkOpenRecords(d);
    expect(out.gone).toEqual([{ table: "property_tasks", id: target }]);
    expect(get.mock.calls.filter((c) => c[0] === `/v1/tasks/${target}`)).toHaveLength(2);
    expect(d.markGone).toHaveBeenCalledExactlyOnceWith("property_tasks", [target]);
  });

  it("doesn't count a 404 that is answered differently the second time", async () => {
    const target = ids("t", 200).find((id) => inSlot(id, slotAt(at("10:00"))))!;
    let first = true;
    const get = vi.fn<Get>(async (path) => {
      if (path === `/v1/tasks/${target}` && first) {
        first = false;
        return NOT_FOUND;
      }
      return FOUND;
    });
    expect((await checkOpenRecords(deps({ get }))).gone).toEqual([]);
  });

  it("never counts another error as gone", async () => {
    const get = vi.fn<Get>(async () => SERVER_ERROR);
    const out = await checkOpenRecords(deps({ get }));
    expect(out.gone).toEqual([]);
    expect(out.errors).toBe(out.checked);
  });

  it("stops asking at its deadline and says how many it left", async () => {
    const out = await checkOpenRecords(deps({ deadline: Date.now() - 1 }));
    expect(out.checked).toBe(0);
    expect(out.unchecked).toBeGreaterThan(0);
  });
});
