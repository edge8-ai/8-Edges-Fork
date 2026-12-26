import { beforeEach, describe, expect, it, vi } from "vitest";
import { PAGE_ROWS, ReadFailure } from "@/kernel/data/read";
import { builderFor, calls, resetFake, script } from "@/kernel/data/testing/fake-company-os";

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("@/kernel/data/supabase", () => ({ companyOsUntyped: { from: (t: string) => builderFor(t), rpc } }));

import { SCORECARD_CATEGORIES } from "../lib/scorecard";
import { readLimits } from "./limits";
import { readScorecard, readScorecardItems, readSnapshotDay, readSnapshots, readTrendHistory, readTrendHistoryOrNull, takeSnapshot } from "./scorecard";

beforeEach(() => {
  resetFake();
  rpc.mockReset();
});

describe("readLimits", () => {
  it("takes the day and the numbers from the view the lists count by", async () => {
    script("property_limits", { data: [{ today: "2026-11-29", tz: "Pacific/Auckland", aged_days: 30, arrears_days: 14, quote_wait_days: 7, renewal_days: 60 }] });
    expect(await readLimits()).toEqual({ today: "2026-11-29", zone: "Pacific/Auckland", longDays: 30, arrearsDays: 14, quoteDays: 7, renewalDays: 60 });
  });

  it("raises when the view says nothing, rather than guessing the day", async () => {
    script("property_limits", { data: [] });
    await expect(readLimits()).rejects.toBeInstanceOf(ReadFailure);
  });
});

describe("readScorecard", () => {
  it("reads every team's counts, what no team holds included, past the first page", async () => {
    const row = { team: "Blue Team", category: "tasks_long", n: 7 };
    const last = { team: null, category: "jobs_long", n: 2 };
    script("property_scorecard", { data: Array.from({ length: PAGE_ROWS }, () => row) }, { data: [last] });
    const rows = await readScorecard();
    expect(rows).toHaveLength(PAGE_ROWS + 1);
    expect(rows.at(-1)).toEqual(last);
  });

  it("raises a failed read, never an empty scorecard", async () => {
    script("property_scorecard", { error: { message: "timeout" } });
    await expect(readScorecard()).rejects.toBeInstanceOf(ReadFailure);
  });
});

describe("snapshots", () => {
  it("reads eight weeks of what the week-on-week table follows", async () => {
    script("property_snapshots", { data: [] });
    await readSnapshots("2026-11-29");
    expect(calls[0].filters).toEqual([["gte", "day", "2026-10-04"], ["in", "category", ["tasks_long", "jobs_long", "dates_pushed"]]]);
  });

  it("says null for a day with no snapshot, so a change is never counted from nothing", async () => {
    script("property_snapshots", { data: [] });
    expect(await readSnapshotDay("2026-11-22")).toBeNull();
  });

  it("takes the day's snapshot, and says how many rows it wrote", async () => {
    rpc.mockResolvedValue({ data: 21, error: null });
    expect(await takeSnapshot()).toBe(21);
    expect(rpc).toHaveBeenCalledWith("property_take_snapshot");
    rpc.mockResolvedValue({ data: null, error: { message: "deadlock" } });
    await expect(takeSnapshot()).rejects.toThrow("take the day's snapshot: deadlock");
  });
});

describe("readScorecardItems", () => {
  const row = {
    item_id: "task:k-1", kind: "task", source_id: "k-1", unit_id: "unit-1", title: "Sample task", address_text: "1 Example St, Sampleton", item_date: "2026-10-01", date_kind: "due",
    bucket: "aged", days_late: 45, assignee_id: "m-2", assignee_name: "Noor", legal_safety: false, money_at_risk: null, tag: null, arrears_due: null,
  };

  it("reads one team's items under one heading, or what no team holds", async () => {
    script("property_scorecard_items", { data: [row] }, { data: [] });
    expect((await readScorecardItems("Blue Team", "tasks_long")).map((i) => i.id)).toEqual(["task:k-1"]);
    await readScorecardItems(null, "tasks_long");
    expect(calls.map((c) => c.filters)).toEqual([
      [["eq", "category", "tasks_long"], ["eq", "team", "Blue Team"]],
      [["eq", "category", "tasks_long"], ["is", "team", null]],
    ]);
  });
});

describe("readTrendHistory", () => {
  it("reads the 27 days before today, when each was taken, and when each limit last changed", async () => {
    const row = { day: "2026-11-22", team: "Blue Team", category: "tasks_long", n: 7, taken_at: "2026-11-22T01:00:00+00:00" };
    script("property_snapshots", { data: [row] });
    script("property_settings", { data: [{ key: "arrears_days", updated_at: "2026-11-09T05:00:00+00:00" }] });

    expect(await readTrendHistory("2026-11-29")).toEqual({ rows: [row], changedAt: { arrears_days: "2026-11-09T05:00:00+00:00" } });

    const snapshots = calls.find((c) => c.table === "property_snapshots");
    expect(snapshots?.filters).toEqual([["gte", "day", "2026-11-02"], ["lt", "day", "2026-11-29"], ["in", "category", SCORECARD_CATEGORIES]]);
  });

  it("leaves the tiles without a trend, rather than failing the page, when its history cannot be read", async () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    script("property_snapshots", { error: { message: "boom" } });
    script("property_settings", { data: [] });
    expect(await readTrendHistoryOrNull("2026-11-29")).toBeNull();
    expect(quiet).toHaveBeenCalled();
    quiet.mockRestore();
  });
});
