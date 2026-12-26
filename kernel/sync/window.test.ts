import { describe, expect, it } from "vitest";
import { markAfter, syncWindow } from "./window";

const now = new Date("2030-05-21T00:00:00Z");
const MARK = "2030-05-20T23:20:00Z";

describe("syncWindow", () => {
  it("resumes from the mark less an hour, open at the top", () => {
    const asked = syncWindow({ mark: MARK, now });
    expect(asked).toMatchObject({ ok: true, window: { since: new Date("2030-05-20T22:20:00Z"), until: null } });
  });

  it("takes a named start as it stands, without the overlap", () => {
    expect(syncWindow({ mark: MARK, now, since: "2030-05-11T00:00:00Z" })).toMatchObject({ ok: true, window: { since: new Date("2030-05-11T00:00:00Z") } });
  });

  it("refuses to run with no mark and no start, rather than starting from today", () => {
    expect(syncWindow({ mark: null, now })).toMatchObject({ ok: false, error: expect.stringContaining("no mark yet") });
  });

  it("refuses a top without a bottom, and a window that would be empty", () => {
    expect(syncWindow({ mark: MARK, now, until: "2030-05-20T00:00:00Z" }).ok).toBe(false);
    expect(syncWindow({ mark: MARK, now, since: "2030-03-21T00:00:00Z", until: "2030-03-17T00:00:00Z" }).ok).toBe(false);
  });

  it("measures an open window to now and a bounded one end to end", () => {
    const since = "2030-03-17T00:00:00Z";
    expect(syncWindow({ mark: null, now, since })).toMatchObject({ ok: false, error: expect.stringContaining("65-day") });
    expect(syncWindow({ mark: null, now, since, allowWide: true }).ok).toBe(true);
    expect(syncWindow({ mark: null, now, since, until: "2030-03-21T00:00:00Z" }).ok).toBe(true);
    expect(syncWindow({ mark: null, now, since: "2030-01-01T00:00:00Z", until: "2030-03-21T00:00:00Z" }).ok).toBe(false);
  });
});

describe("markAfter", () => {
  const clean = { mark: "2030-05-19T00:00:00Z", newest: MARK, bounded: false, cutShort: false, unfinished: 0 };

  it("moves to the newest row a clean, open-ended run wrote", () => {
    expect(markAfter(clean)).toMatchObject({ mark: MARK, moved: true });
    expect(markAfter({ ...clean, mark: null })).toMatchObject({ mark: MARK, moved: true });
  });

  it.each([
    ["a healed window in the past", { bounded: true }, "bounded window"],
    ["a run that hit its page limit", { cutShort: true }, "page limit"],
    ["a run with work unfinished", { unfinished: 1 }, "did not finish"],
    ["all three, for the first reason", { bounded: true, cutShort: true, unfinished: 1 }, "bounded window"],
    ["a window in which nothing changed", { newest: null }, "nothing was modified"],
    ["a re-read of older rows: it never goes backwards", { newest: "2030-05-11T00:00:00Z" }, "nothing newer"],
  ])("stays after %s", (_name, end, why) => {
    const after = markAfter({ ...clean, ...end });
    expect(after).toMatchObject({ mark: clean.mark, moved: false });
    expect(after.why).toContain(why);
  });
});
