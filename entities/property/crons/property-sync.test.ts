import { beforeEach, describe, expect, it, vi } from "vitest";

// The kernel's real outcome rule judges the response; only the run row is stubbed.
vi.mock("@/kernel/audit/routine-runs", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/kernel/audit/routine-runs")>()),
  withRoutineRun: (_id: string, req: Request, handler: (req: Request) => Promise<Response>) => handler(req),
}));
const { run, going, recorded, after } = vi.hoisted(() => ({ run: vi.fn(), going: vi.fn(), recorded: vi.fn(), after: vi.fn() }));
vi.mock("@/entities/property/data/run", () => ({ runSync: run }));
vi.mock("@/entities/property/data/after-sync", () => ({ afterSync: after }));
vi.mock("@/kernel/data/sync-runs", () => ({ anotherRunGoing: going, lastRecorded: recorded }));

import { GET } from "./property-sync";

const call = async () => {
  const res = await GET(new Request("https://example.com/api/cron/property-sync/"));
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
};

beforeEach(() => {
  run.mockReset();
  going.mockReset().mockResolvedValue(false);
  recorded.mockReset().mockResolvedValue(null);
  after.mockReset().mockResolvedValue({ checks: 9, checks_failed: [] });
});

describe("the property sync routine", () => {
  const members = { matched: 0, linked: 0, unmatched: 0, ambiguous: 0, failures: [] as string[] };
  const complete = {
    sync: { written: 1, invalid: 0, incomplete: false, resourcesDone: 11, failures: [], resources: [] },
    members,
    reconciliation: null,
    openCheck: { slot: 0, checked: 4, gone: [], errors: 0, unchecked: 0 },
    loginFailure: null,
  };

  it("steps aside for a run that is still going, and asks the system nothing", async () => {
    going.mockResolvedValue(true);
    expect(await call()).toEqual({ status: 200, body: { status: "skipped", reason: "Another run is still going." } });
    expect(run).not.toHaveBeenCalled();
  });

  it("is skipped, not an error, until the system is connected", async () => {
    run.mockResolvedValue({ skipped: "Set up. Next: someone connects it." });
    expect(await call()).toEqual({ status: 200, body: { status: "skipped", reason: "Set up. Next: someone connects it." } });
  });

  it("reports the member links, and a member it could not link never fails the run", async () => {
    const links = { ...members, matched: 3, linked: 2, unmatched: 13, failures: ["m-1: a member's person: timeout"] };
    run.mockResolvedValue({ ...complete, members: links });
    const { status, body } = await call();
    expect(status).toBe(200);
    expect(body).toMatchObject({ status: "ok", members_linked: 2, member_links: links, failures: [] });
  });

  it("reports the open records it asked about, and failing to ask never fails the run", async () => {
    run.mockResolvedValueOnce(complete).mockResolvedValueOnce({ ...complete, openCheck: { error: "timed out" } });
    expect((await call()).body).toMatchObject({ status: "ok", open_check: { checked: 4 } });
    expect((await call()).body).toMatchObject({ status: "ok", open_check: { error: "timed out" } });
  });

  it("runs the lists' own work after a complete sync, and a problem there never fails the run", async () => {
    after.mockResolvedValue({ checks: 9, checks_failed: ["owners_present/all: expected 0, found 2"], errors: ["snapshot: timeout"] });
    run.mockResolvedValue(complete);
    const { status, body } = await call();
    expect(status).toBe(200);
    expect(body).toMatchObject({ status: "ok", lists: { checks: 9, errors: ["snapshot: timeout"] }, failures: [] });
  });

  it("leaves the lists alone after a sync that stopped early or missed a resource", async () => {
    run.mockResolvedValueOnce({ ...complete, sync: { ...complete.sync, incomplete: true } });
    expect((await call()).body.lists).toBeNull();
    run.mockResolvedValueOnce({ ...complete, sync: { ...complete.sync, failures: [{ subject: "units", step: "sync", error: "HTTP 503" }] } });
    await call();
    expect(after).not.toHaveBeenCalled();
  });

  it("is an error run naming the resource that still failed", async () => {
    run.mockResolvedValue({ ...complete, sync: { ...complete.sync, failures: [{ subject: "units", step: "sync", error: "HTTP 503" }] } });
    const { status, body } = await call();
    expect(status).toBe(500);
    expect(body.error).toBe("units at sync: HTTP 503");
  });

  it("is an error run at a failed login, which it records for the next run to read back", async () => {
    const failure = { fingerprint: "abc", refused: true, at: "2026-11-01T00:00:00.000Z" };
    run.mockResolvedValue({ failed: "login failed", loginFailure: failure });
    const { status, body } = await call();
    expect(status).toBe(500);
    expect(body).toMatchObject({ login_failure: failure });
    recorded.mockResolvedValue(failure);
    await call();
    expect(run).toHaveBeenLastCalledWith({ dryRun: false, failedBefore: failure });
  });

  it("starts afresh when what an earlier run recorded cannot be read as a failure", async () => {
    recorded.mockResolvedValue({ odd: true });
    run.mockResolvedValue(complete);
    await call();
    expect(run).toHaveBeenCalledWith({ dryRun: false, failedBefore: null });
  });
});
