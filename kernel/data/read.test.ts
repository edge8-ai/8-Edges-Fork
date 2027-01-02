import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { ReadFailure, PAGE_ROWS, IN_CHUNK, mustPages, mustPagesIn, mustRows, mustCount, readOr, countOr, orFallback, orError } from "./read";

const ok = <T,>(data: T) => ({ data, error: null });
const bad = (message: string) => ({ data: null, error: { message } });
const badCount = (message: string) => ({ count: null, error: { message } });

describe("the must* reads: a failure is raised, never defaulted", () => {
  it("returns the data when the read succeeded", () => {
    expect(mustRows(ok([{ id: "a" }]), "[x] t")).toEqual([{ id: "a" }]);
    expect(mustCount({ count: 3, error: null }, "[x] t")).toBe(3);
  });

  it("distinguishes an empty result from a failure", () => {
    // The whole point: both of these used to produce the same value.
    expect(mustRows(ok([]), "[x] t")).toEqual([]);
    expect(() => mustRows(bad("timeout"), "[x] t")).toThrow(ReadFailure);
  });

  it("carries what failed and why", () => {
    try {
      mustCount(badCount("connection reset"), "[team/hiring] job_requisitions");
      expect.unreachable("should have thrown");
    } catch (e) {
      expect(e).toBeInstanceOf(ReadFailure);
      const f = e as ReadFailure;
      expect(f.what).toBe("[team/hiring] job_requisitions");
      expect(f.reason).toBe("connection reset");
      expect(f.message).toContain("connection reset");
    }
  });

  it("treats a missing count with no error as a genuine zero", () => {
    // head:true counts come back with data null; no error means no rows.
    expect(mustCount({ count: null, error: null }, "[x] t")).toBe(0);
  });

});

describe("the *Or reads: the caller names the fallback", () => {
  beforeEach(() => vi.spyOn(console, "error").mockImplementation(() => {}));
  afterEach(() => vi.restoreAllMocks());

  it("returns the fallback and logs when the read failed", () => {
    expect(readOr(bad("timeout"), "[x] t", null)).toBeNull();
    expect(readOr(bad("timeout"), "[x] t", [] as string[])).toEqual([]);
    expect(countOr(badCount("timeout"), "[x] t", 0)).toBe(0);
    expect(console.error).toHaveBeenCalledTimes(3);
  });

  it("does not log when the read merely found nothing", () => {
    expect(readOr({ data: null, error: null }, "[x] t", "none")).toBe("none");
    expect(console.error).not.toHaveBeenCalled();
  });

  it("lets the fallback be a different shape from the row", () => {
    // The signature that stops `null` collapsing the row type to `never`.
    const v: { id: string } | null = readOr(ok({ id: "a" }), "[x] t", null);
    expect(v).toEqual({ id: "a" });
  });
});

describe("orFallback: a read that raises, where the page can do without it", () => {
  beforeEach(() => vi.spyOn(console, "error").mockImplementation(() => {}));
  afterEach(() => vi.restoreAllMocks());

  const names = async (failed: boolean): Promise<Map<string, { shown: string }>> => {
    mustRows(failed ? bad("timeout") : ok([]), "[people] names");
    return new Map([["p1", { shown: "Ann" }]]);
  };

  it("answers what was read, and logs nothing", async () => {
    expect((await orFallback(names(false), "[x] people", new Map())).get("p1")).toEqual({ shown: "Ann" });
    expect(console.error).not.toHaveBeenCalled();
  });

  it("answers the named fallback for a failed read, and logs whose it was and why", async () => {
    expect((await orFallback(names(true), "[x] people", new Map())).size).toBe(0);
    expect(await orFallback(names(true), "[x] people", null)).toBeNull();
    expect(console.error).toHaveBeenCalledWith("[read] [x] people", "read failed: [people] names: timeout");
  });

  it("keeps the row type when the fallback is an empty map", async () => {
    const found = await orFallback(names(false), "[x] people", new Map());
    // @ts-expect-error a row has no such column, and an untyped fallback would hide that.
    expect(found.get("p1")?.nothing).toBeUndefined();
  });

  it("lets anything that is not a failed read through, because that is a bug and not an outage", async () => {
    const broken = Promise.reject(new TypeError("x is not a function"));
    await expect(orFallback(broken, "[x] people", null)).rejects.toBeInstanceOf(TypeError);
  });
});

describe("orError: a read that raises, for a caller that returns the failure", () => {
  it("answers what the read found", async () => {
    expect(await orError(Promise.resolve(["a"]))).toEqual({ data: ["a"], error: null });
  });

  it("hands back the database's own message, and no data to mistake for an empty answer", async () => {
    const failed = Promise.reject(new ReadFailure("[people] names", "timeout"));
    expect(await orError(failed)).toEqual({ data: null, error: { message: "timeout" } });
  });

  it("lets anything that is not a failed read through", async () => {
    await expect(orError(Promise.reject(new TypeError("x is not a function")))).rejects.toBeInstanceOf(TypeError);
  });
});

describe("mustPages: every page of a read, raised like mustRows", () => {
  it("asks page after page until a short page, in order", async () => {
    const all = Array.from({ length: PAGE_ROWS * 2 + 5 }, (_, i) => ({ i }));
    const asked: [number, number][] = [];
    const rows = await mustPages<{ i: number }>("[x] t", async (from, to) => {
      asked.push([from, to]);
      return ok(all.slice(from, to + 1));
    });
    expect(rows).toEqual(all);
    expect(asked).toEqual([
      [0, PAGE_ROWS - 1],
      [PAGE_ROWS, PAGE_ROWS * 2 - 1],
      [PAGE_ROWS * 2, PAGE_ROWS * 3 - 1],
    ]);
  });

  it("raises a failed page instead of returning the pages before it", async () => {
    let n = 0;
    const full = Array.from({ length: PAGE_ROWS }, () => ({}));
    await expect(mustPages("[x] t", async () => (n++ === 0 ? ok(full) : bad("timeout")))).rejects.toBeInstanceOf(ReadFailure);
  });
});

describe("mustPagesIn: every page for every chunk of ids", () => {
  it("slices the ids by IN_CHUNK, pages each slice, and keeps the order", async () => {
    const ids = Array.from({ length: IN_CHUNK * 2 + 3 }, (_, i) => `id-${i}`);
    const asked: string[][] = [];
    const rows = await mustPagesIn<{ id: string }>(ids, "[x] t", async (slice, from, to) => {
      if (from === 0) asked.push(slice);
      return ok(slice.slice(from, to + 1).map((id) => ({ id })));
    });
    expect(asked.map((s) => s.length)).toEqual([IN_CHUNK, IN_CHUNK, 3]);
    expect(rows.map((r) => r.id)).toEqual(ids);
  });

  it("asks nothing for no ids", async () => {
    const read = vi.fn(async () => ok([]));
    expect(await mustPagesIn([], "[x] t", read)).toEqual([]);
    expect(read).not.toHaveBeenCalled();
  });

  it("raises a failed chunk instead of returning the chunks before it", async () => {
    const ids = Array.from({ length: IN_CHUNK + 1 }, (_, i) => `id-${i}`);
    await expect(mustPagesIn(ids, "[x] t", async (slice) => (slice.length === IN_CHUNK ? ok([]) : bad("timeout")))).rejects.toBeInstanceOf(ReadFailure);
  });
});
