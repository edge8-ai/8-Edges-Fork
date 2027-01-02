import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { builderFor, calls, resetFake, script } from "@/kernel/data/testing/fake-company-os";

vi.mock("@/kernel/data/supabase", () => ({
  companyOs: { from: (table: string) => builderFor(table) },
  companyOsUntyped: { from: (table: string) => builderFor(table) },
}));

import { propertyMe } from "../adapters/propertyme";
import type { CursorName, PropertySource, SourceGet } from "../lib/source";
import type { Cursor, SyncStore } from "../lib/sync";
import { dueWork, runSync, runWith, syncNow, type RunIO } from "./run";

// Thirteen hours ahead of UTC in November 2026.
const ZONE = "Pacific/Auckland";
const SETTINGS = { zone: ZONE, historyFrom: null };
const finished = (at: string): Cursor => ({ change: null, completedAt: at });
const cursors = (entries: [CursorName, Cursor][] = []) => new Map<CursorName, Cursor>(entries);

// 8 November 2026 is a Sunday in that zone; it begins at 11:00 UTC on the Saturday.
const SUNDAY_MORNING = new Date("2026-11-07T20:00:00Z");
const THURSDAY = new Date("2026-11-04T20:00:00Z");

describe("the work a run owes beyond reading the resources", () => {
  it("is all due when none of it has ever finished, the sweep only on a Sunday", () => {
    expect(dueWork(cursors(), SUNDAY_MORNING, ZONE)).toEqual({ sweep: true, reconcile: true });
    expect(dueWork(cursors(), THURSDAY, ZONE)).toEqual({ sweep: false, reconcile: true });
  });

  it("goes by the agency's Sunday, not UTC's", () => {
    expect(dueWork(cursors(), new Date("2026-11-07T11:30:00Z"), ZONE).sweep).toBe(true);
    expect(dueWork(cursors(), new Date("2026-11-08T11:30:00Z"), ZONE).sweep).toBe(false);
  });

  it("is not due again on the next run", () => {
    const earlier = cursors([["sweep", finished("2026-11-07T19:45:00Z")], ["reconcile", finished("2026-11-07T19:45:00Z")]]);
    expect(dueWork(earlier, SUNDAY_MORNING, ZONE)).toEqual({ sweep: false, reconcile: false });
  });

  it("is due again after twenty hours, so a run a little earlier than yesterday's still does it", () => {
    expect(dueWork(cursors([["reconcile", finished("2026-11-06T23:59:00Z")]]), SUNDAY_MORNING, ZONE).reconcile).toBe(true);
    expect(dueWork(cursors([["reconcile", finished("2026-11-07T00:01:00Z")]]), SUNDAY_MORNING, ZONE).reconcile).toBe(false);
  });
});

describe("a whole run", () => {
  const only = (...resources: string[]): PropertySource => ({ ...propertyMe, specs: propertyMe.specs.filter((s) => resources.includes(s.resource)) });
  const store = () => ({
    readCursors: vi.fn(async () => cursors()),
    readHashes: vi.fn(async () => new Map()),
    upsert: vi.fn(async () => undefined),
    insertNew: vi.fn(async () => undefined),
    patch: vi.fn(async () => undefined),
    writeCursor: vi.fn(async () => undefined),
    markAbsent: vi.fn(async () => undefined),
    markGone: vi.fn(async () => undefined),
  }) satisfies SyncStore;
  const none: SourceGet = async <T,>() => ({ ok: true as const, data: [] as unknown as T });
  const io = (over: Partial<RunIO> = {}) => {
    const s = store();
    const fakes = {
      source: only(), get: none, store: s,
      members: { unlinked: vi.fn(async () => []), team: vi.fn(async () => []), linkedPeople: vi.fn(async () => new Set<string>()), link: vi.fn(async () => true) },
      countOurs: vi.fn(async () => 0),
      openIds: vi.fn(async () => [] as string[]),
      markGone: vi.fn(async () => undefined),
      ...over,
    };
    return { fakes, store: s, marks: () => s.writeCursor.mock.calls.map((c) => (c as unknown[])[0]) };
  };

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(SUNDAY_MORNING);
  });
  afterEach(() => vi.useRealTimers());

  it("marks its sweep and its reconciliation done, so neither runs again that day", async () => {
    const { fakes, marks } = io();
    const out = await runWith(fakes, SETTINGS, { dryRun: false });
    expect(out.sync).toMatchObject({ sweep: true, incomplete: false, failures: [] });
    expect(out.reconciliation).not.toBeNull();
    expect(out.openCheck).toMatchObject({ checked: 0, gone: [] });
    expect(marks()).toEqual(["reconcile", "sweep"]);
  });

  it("leaves the sweep due and asks about no open record after a resource failed", async () => {
    const { fakes, marks } = io({ source: only("members"), get: async () => ({ ok: false, error: "HTTP 503", status: 503, retryable: true }) });
    const out = await runWith(fakes, SETTINGS, { dryRun: false });
    expect(out.sync.failures).toMatchObject([{ subject: "members", error: "HTTP 503" }]);
    expect(out.openCheck).toBeNull();
    expect(fakes.openIds).not.toHaveBeenCalled();
    expect(marks()).not.toContain("sweep");
  });

  it("neither reconciles nor marks anything done when it runs out of time", async () => {
    const slow: SourceGet = async <T,>() => {
      vi.setSystemTime(Date.now() + 241_000);
      return { ok: true as const, data: [{ Id: "m1" }] as unknown as T };
    };
    const { fakes, marks } = io({ source: only("members", "tasks"), get: slow });
    const out = await runWith(fakes, SETTINGS, { dryRun: false });
    expect(out.sync.incomplete).toBe(true);
    expect(out).toMatchObject({ reconciliation: null, openCheck: null });
    expect(marks()).toEqual(["members"]);
  });

  it("writes nothing at all on a dry run, and always reconciles it", async () => {
    const { fakes, store: s } = io({ source: only("members"), get: async <T,>() => ({ ok: true as const, data: [{ Id: "m1", Email: "mika@example.com" }] as unknown as T }) });
    s.readCursors.mockResolvedValue(cursors([["reconcile", finished(SUNDAY_MORNING.toISOString())]]));
    const out = await runWith(fakes, SETTINGS, { dryRun: true });
    expect(out.reconciliation).not.toBeNull();
    for (const write of [s.upsert, s.insertNew, s.patch, s.writeCursor, s.markAbsent, s.markGone, fakes.markGone]) expect(write).not.toHaveBeenCalled();
  });

  it("keeps what it read when the open records cannot be asked about", async () => {
    const { fakes } = io({ openIds: vi.fn(async () => { throw new Error("timeout"); }) });
    const out = await runWith(fakes, SETTINGS, { dryRun: false });
    expect(out.openCheck).toEqual({ error: "timeout" });
    expect(out.sync.failures).toEqual([]);
  });
});

describe("before a run can start", () => {
  const fetchMock = vi.fn();
  const connected = { connected_by: "p1", connected_at: "2026-10-13T02:00:00Z", scope: "read", last_refreshed_at: null };
  const login = { access_token: "a", refresh_token: "r", access_token_expires_at: new Date(Date.now() + 3_600_000).toISOString() };
  const zone = { data: [{ key: "timezone", value: ZONE }] };

  beforeEach(() => {
    resetFake();
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
    for (const name of propertyMe.login.variables) vi.stubEnv(name, "set");
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("says what it still waits for: the variables, then a person, then the time zone", async () => {
    vi.stubEnv("PROPERTYME_CLIENT_ID", "");
    expect(await runSync({ dryRun: false })).toEqual({ skipped: expect.stringContaining("Not set up: waiting for PROPERTYME_CLIENT_ID") });
    vi.stubEnv("PROPERTYME_CLIENT_ID", "set");
    script("property_connections", { data: [] }, { data: [connected] });
    expect(await runSync({ dryRun: false })).toEqual({ skipped: expect.stringContaining("connects it") });
    script("property_settings", { data: [] });
    expect(await runSync({ dryRun: false })).toEqual({ skipped: expect.stringContaining("time zone") });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("ends at a login that fails, reads nothing, and says what the next run must not repeat", async () => {
    script("property_connections", { data: [connected] }, { data: [{ ...login, access_token_expires_at: null }] });
    script("property_settings", zone);
    fetchMock.mockResolvedValue(new Response('{"error":"invalid_grant"}', { status: 400 }));
    expect(await runSync({ dryRun: false })).toEqual({ failed: expect.stringContaining("login failed"), loginFailure: expect.objectContaining({ refused: true }) });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("reads a few resources at once for a person, and never moves a cursor", async () => {
    script("property_connections", { data: [connected] }, { data: [login] });
    script("property_settings", zone);
    script("property_sync_cursors", { data: [{ resource: "tasks", last_change: "41", completed_at: "2026-11-01T00:00:00Z" }] });
    script("property_tasks", { data: null });
    fetchMock.mockResolvedValue(new Response('[{"Id":"t1","TaskStatus":"Open","Timestamp":42}]'));
    const out = await syncNow(["tasks"], 20_000);
    expect(out).toMatchObject({ sync: { written: 1, failures: [] } });
    expect(String(fetchMock.mock.calls[0][0])).toContain("Timestamp=41");
    expect(calls.filter((c) => c.table === "property_sync_cursors").map((c) => c.ops[0])).toEqual(["select"]);
  });
});
