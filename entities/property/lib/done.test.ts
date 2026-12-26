import { describe, expect, it } from "vitest";
import { SYNC_MARGIN_MS, judgeDone } from "./done";

const NOW = new Date("2026-11-09T03:00:00Z");
const ago = (ms: number) => new Date(NOW.getTime() - ms).toISOString();
const one = (over: Partial<{ done_at: string; still_open_at: string | null }>) => [{ item_id: "job:a", done_at: ago(60_000), still_open_at: null, ...over }];
const OPEN = new Set(["job:a"]);

describe("judgeDone", () => {
  it("lets go of a Done whose item the property system closed", () => {
    expect(judgeDone(one({}), new Set(), NOW)).toEqual({ close: ["job:a"], stillOpen: [] });
  });

  it("marks still open a Done the sync still finds open, once the sync surely started after it", () => {
    expect(judgeDone(one({ done_at: ago(SYNC_MARGIN_MS) }), OPEN, NOW)).toEqual({ close: [], stillOpen: ["job:a"] });
  });

  it("leaves a fresh Done waiting: a sync that started before it read the item open", () => {
    expect(judgeDone(one({ done_at: ago(SYNC_MARGIN_MS - 1) }), OPEN, NOW)).toEqual({ close: [], stillOpen: [] });
  });

  it("leaves a Done already marked still open alone until the property system closes it", () => {
    const marked = one({ done_at: ago(SYNC_MARGIN_MS * 3), still_open_at: ago(SYNC_MARGIN_MS) });
    expect(judgeDone(marked, OPEN, NOW)).toEqual({ close: [], stillOpen: [] });
    expect(judgeDone(marked, new Set(), NOW)).toEqual({ close: ["job:a"], stillOpen: [] });
  });
});
