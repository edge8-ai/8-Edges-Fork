import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Lark refuses a Minutes search longer than a month, so a longer look back has
// to go out as several searches that leave no gap.

vi.mock("@/kernel/identity/practice-shared", () => ({ worldForRequest: async () => "real" }));

import { searchOwnMinutes } from "./lark-user";

const DAY = 86_400_000;
type Window = { start_time: string; end_time: string };
let windows: Window[] = [];
let replies: string[][] = [];

beforeEach(() => {
  windows = [];
  replies = [];
  vi.useFakeTimers({ now: new Date("2026-12-28T10:00:00Z") });
  vi.stubGlobal("fetch", async (_url: string, init: { body: string }) => {
    windows.push(JSON.parse(init.body).filter.create_time);
    const items = (replies.shift() ?? []).map((token) => ({ token }));
    return new Response(JSON.stringify({ code: 0, data: { items, has_more: false } }));
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("searchOwnMinutes", () => {
  it("splits sixty days into back-to-back windows under a month, and returns each recording once", async () => {
    replies = [["a", "b"], ["b", "c"], ["d"]];
    const since = "2026-10-29T00:00:00+07:00";

    const res = await searchOwnMinutes("t", "ou_1", "1-1", since);

    expect(res).toEqual({ ok: true, tokens: ["a", "b", "c", "d"] });
    expect(windows).toHaveLength(3);
    expect(windows[0].start_time).toBe(new Date(since).toISOString());
    expect(windows[2].end_time).toBe("2026-12-28T10:00:00.000Z");
    for (const [i, w] of windows.entries()) {
      expect(Date.parse(w.end_time) - Date.parse(w.start_time)).toBeLessThanOrEqual(28 * DAY);
      if (i > 0) expect(w.start_time).toBe(windows[i - 1].end_time);
    }
  });

  it("sends one search for two weeks", async () => {
    await searchOwnMinutes("t", "ou_1", "1-1", "2026-12-14T00:00:00+07:00");
    expect(windows).toHaveLength(1);
  });
});
