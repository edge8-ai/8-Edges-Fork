import { describe, expect, it } from "vitest";
import { freshnessOf, missedRuns, type StepRun } from "./freshness";

const at = (time: string) => new Date(`2026-11-08T${time}Z`);
const run = (status: string, started: string, over: Partial<StepRun> = {}): StepRun => ({ status, started_at: at(started).toISOString(), finished_at: at(started).toISOString(), incomplete: false, ...over });

describe("missedRuns", () => {
  it("counts the quarter hours since a run, each given five minutes to finish", () => {
    expect(missedRuns(at("10:00:07"), at("10:19:00"))).toBe(0);
    expect(missedRuns(at("10:00:07"), at("10:21:00"))).toBe(1);
    expect(missedRuns(at("10:00:07"), at("10:36:00"))).toBe(2);
    // A run a person started between two of them.
    expect(missedRuns(at("10:14:00"), at("10:15:30"))).toBe(0);
  });
});

describe("freshnessOf", () => {
  it("is fresh when the newest run was ok and at most one has been missed", () => {
    expect(freshnessOf([run("ok", "10:00:07")], at("10:21:00"))).toEqual({ state: "fresh", asAt: at("10:00:07").toISOString(), failedAt: null });
  });

  it("is stale once two runs have been missed, and says so ahead of the last one having stopped early", () => {
    expect(freshnessOf([run("ok", "10:00:07", { incomplete: true })], at("10:21:00")).state).toBe("partial");
    expect(freshnessOf([run("ok", "10:00:07", { incomplete: true })], at("10:36:00")).state).toBe("stale");
  });

  it("is failed when the newest finished run failed or died, and still says what the numbers are as at", () => {
    const ok = run("ok", "09:45:07");
    expect(freshnessOf([run("error", "10:00:07"), ok], at("10:02:00"))).toEqual({ state: "failed", asAt: ok.finished_at, failedAt: at("10:00:07").toISOString() });
    expect(freshnessOf([run("died", "10:00:07"), ok], at("10:02:00")).state).toBe("failed");
  });

  it("is never when no run has finished ok, and a skipped run is not one", () => {
    expect(freshnessOf([], at("10:02:00")).state).toBe("never");
    expect(freshnessOf([run("skipped", "10:00:07")], at("10:02:00")).state).toBe("never");
  });
});
