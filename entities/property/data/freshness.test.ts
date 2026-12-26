import { beforeEach, describe, expect, it, vi } from "vitest";
import { builderFor, calls, resetFake, script } from "@/kernel/data/testing/fake-company-os";

vi.mock("@/kernel/data/supabase", () => ({ companyOs: { from: (t: string) => builderFor(t) } }));

import { readFreshness, readFreshnessOrNull } from "./freshness";

const run = (id: string, status: string, time: string, incomplete: unknown = null) => ({ id, status, started_at: `2026-11-08T${time}Z`, finished_at: `2026-11-08T${time}Z`, incomplete });
const NOW = new Date("2026-11-08T10:02:00Z");

beforeEach(() => resetFake());

describe("readFreshness", () => {
  it("still knows the last good run after a long run of failures", async () => {
    script("routine_runs", { data: [run("r-9", "error", "10:00:00")] }, { data: [run("r-1", "ok", "02:00:00")] });
    expect(await readFreshness(NOW)).toEqual({ state: "failed", asAt: "2026-11-08T02:00:00Z", failedAt: "2026-11-08T10:00:00Z" });
    for (const c of calls) expect(c.filters).toContainEqual(["eq", "routine_id", "/api/cron/property-sync/"]);
  });

  it("reads a run that stopped early as partial, and only when it said so", async () => {
    script("routine_runs", { data: [run("r-1", "ok", "10:00:00", true)] }, { data: [run("r-1", "ok", "10:00:00", true)] });
    expect((await readFreshness(NOW)).state).toBe("partial");
    script("routine_runs", { data: [run("r-1", "ok", "10:00:00", "true")] }, { data: [run("r-1", "ok", "10:00:00", "true")] });
    expect((await readFreshness(NOW)).state).toBe("fresh");
  });

  it("is null, and logged, when the runs cannot be read", async () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    script("routine_runs", { error: { message: "timeout" } }, { data: [] });
    expect(await readFreshnessOrNull(NOW)).toBeNull();
    expect(quiet).toHaveBeenCalled();
    quiet.mockRestore();
  });
});
