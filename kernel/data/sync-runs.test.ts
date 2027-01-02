import { beforeEach, describe, expect, it, vi } from "vitest";
import { builderFor, calls, resetFake, script } from "@/kernel/data/testing/fake-company-os";

vi.mock("@/kernel/data/supabase", () => ({ companyOs: { from: (table: string) => builderFor(table) } }));

import { anotherRunGoing, lastRecorded, routinesSucceeded } from "./sync-runs";

const ROUTINE = "/api/cron/books-sync/";
const now = new Date("2030-05-21T01:00:00Z");
beforeEach(() => resetFake());

describe("lastRecorded", () => {
  it("answers what the latest run that recorded the key said", async () => {
    script("routine_runs", { data: [{ result: { mark: "2030-05-20T23:20:00Z", rows: 3 } }] });
    expect(await lastRecorded(ROUTINE, "mark")).toBe("2030-05-20T23:20:00Z");
    expect(calls[0].filters).toEqual([["eq", "routine_id", ROUTINE], ["not", "result->>mark", "is", null]]);
  });

  it("is null when no run recorded it, and raises a failed read", async () => {
    script("routine_runs", { data: [] }, { error: { message: "timeout" } });
    expect(await lastRecorded(ROUTINE, "mark")).toBeNull();
    await expect(lastRecorded(ROUTINE, "mark")).rejects.toThrow("timeout");
  });
});

describe("anotherRunGoing", () => {
  const going = [
    { id: "b", started_at: "2030-05-21T00:59:30Z" },
    { id: "a", started_at: "2030-05-21T00:59:00Z" },
  ];
  const ask = (runId: string | null) => anotherRunGoing(ROUTINE, { runId, maxSeconds: 300, now });

  it("lets the earliest run go on and has the others step aside", async () => {
    script("routine_runs", { data: going }, { data: going }, { data: going });
    expect([await ask("a"), await ask("b"), await ask(null)]).toEqual([false, true, true]);
  });

  it("is false with nothing running, and never counts a run older than the longest one can last", async () => {
    script("routine_runs", { data: [] });
    expect(await ask("a")).toBe(false);
    expect(calls[0].filters).toContainEqual(["gte", "started_at", "2030-05-21T00:55:00.000Z"]);
  });

  it("raises a failed read rather than letting two runs go at once", async () => {
    script("routine_runs", { error: { message: "timeout" } });
    await expect(ask("a")).rejects.toThrow("timeout");
  });
});

describe("routinesSucceeded", () => {
  const alarm = routinesSucceeded({ id: "T.1", name: "the syncs succeeded", routines: ["one", "two", "three", "four"], since: (at) => new Date(at.getTime() - 86_400_000) });
  const run = (routine_id: string, status: string, summary: string | null = null, error: string | null = null) => ({ routine_id, status, summary, error });

  it("passes when each has an ok run, even with a failed one beside it", async () => {
    script("routine_runs", { data: [run("one", "error"), run("one", "ok"), run("two", "ok"), run("three", "ok"), run("four", "ok")] });
    expect(await alarm.check(now)).toMatchObject({ ok: true });
    expect(calls[0].filters).toContainEqual(["gte", "started_at", "2030-05-20T01:00:00.000Z"]);
  });

  it("reads past the first thousand runs, where a slower routine's ok run may sit", async () => {
    const busy = Array.from({ length: 1000 }, () => run("one", "ok"));
    script("routine_runs", { data: busy }, { data: [run("two", "ok"), run("three", "ok"), run("four", "ok")] });
    expect(await alarm.check(now)).toMatchObject({ ok: true });
  });

  it("names each one that did not, with what its newest run did instead", async () => {
    script("routine_runs", { data: [run("one", "ok"), run("two", "error", null, "Traceback\n  line 3\nBooks answered 500"), run("three", "skipped", "another run is going")] });
    const { ok, detail } = await alarm.check(now);
    expect(ok).toBe(false);
    expect(detail).toContain("two (error: Books answered 500)");
    expect(detail).toContain("three (skipped: another run is going)");
    expect(detail).toContain("four (no run)");
    expect(detail).not.toContain("one (");
  });
});
