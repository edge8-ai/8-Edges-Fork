import { describe, expect, it } from "vitest";
import { records } from "./__fixtures__/records";
import { dateOnly, instantIn, localClock, mapBalance, mapContact, mapInspection, mapJob, mapLot, mapMember, mapTask, mapTenancy } from "./mappers";

// Thirteen hours ahead of UTC in October 2026, twelve in June.
const ZONE = "Pacific/Auckland";
const row = (mapped: ReturnType<typeof mapContact>) => {
  if (!mapped.ok) throw new Error(mapped.reason);
  return mapped.row;
};

describe("PropertyMe's records as our rows", () => {
  it("keep a Timestamp above 2^53 exactly", () => {
    expect(row(mapContact(records.contacts[0], ZONE)).source_change).toBe("9007199254740993");
  });

  it("map a contact, its email lower-cased and its mobile number first", () => {
    expect(row(mapContact(records.contacts[0], ZONE))).toMatchObject({
      id: "con-owner-1", email: "owner.one@example.com", phone: "0491 570 006", is_owner: true, is_tenant: false, gone_at: null,
      source_updated_at: "2026-09-30T20:30:00.000Z",
    });
    expect(row(mapContact(records.contacts[2], ZONE)).phone).toBe("0491 570 156");
  });

  it("refuse only a record without an Id, and say why", () => {
    expect(mapContact(records.contacts[4], ZONE)).toEqual({ ok: false, reason: expect.stringContaining("Id") });
  });

  it("map every sample record of every resource", () => {
    const pairs = [
      [mapMember, records.members], [mapContact, records.contacts.slice(0, 4)], [mapLot, records.lots],
      [mapLot, records.lots_archived], [mapTenancy, records.tenancies], [mapBalance, records.balances],
      [mapInspection, records.inspections], [mapJob, records.jobtasks], [mapTask, records.tasks],
    ] as const;
    for (const [map, recs] of pairs) for (const rec of recs) expect(map(rec, ZONE).ok).toBe(true);
  });

  it("split a member's groups at the bars, and name one by first and last when it has no whole name", () => {
    expect(row(mapMember(records.members[0]))).toMatchObject({ name: "Mika Example", email: "mika@example.com", groups: ["Blue Team", "Managers"], job_title: "Property Manager" });
    expect(row(mapMember(records.members[1]))).toMatchObject({ name: "Tove Example", groups: ["Green Team"], job_title: null });
    expect(row(mapMember({ Id: "mem-3" }))).toMatchObject({ name: null, email: null, groups: [] });
  });

  it("map a unit with its dates and manager, and an archived one that has no Timestamp", () => {
    expect(row(mapLot(records.lots[0], ZONE))).toMatchObject({ next_inspection_on: "2026-10-20", manager_id: "mem-1", is_vacant: false });
    expect(row(mapLot(records.lots_archived[0], ZONE))).toMatchObject({ id: "lot-9", is_archived: true, source_change: null });
  });

  it("keep a tenancy and its balance on separate columns of one row", () => {
    const tenancy = row(mapTenancy(records.tenancies[0], ZONE));
    const balance = row(mapBalance(records.balances[0]));
    expect(tenancy).toMatchObject({ id: "ten-1", rent_amount: 610.5, is_present: true });
    expect(balance).toEqual({ id: "ten-1", arrears_days: 4, arrears_amount: 240.25 });
    expect(Object.keys(tenancy).filter((k) => k !== "id" && k in balance)).toEqual([]);
  });

  it("read a tenancy as paid to its effective date, which counts a part payment", () => {
    expect(row(mapTenancy(records.tenancies[0], ZONE)).paid_to).toBe("2026-10-09");
    expect(row(mapTenancy({ Id: "ten-2", PaidTo: "2026-10-02T00:00:00" }, ZONE)).paid_to).toBe("2026-10-02");
  });

  it("read a job's priority from its word and a task's from its number", () => {
    expect(row(mapJob(records.jobtasks[0], ZONE))).toMatchObject({ rank: 2, state: "open", source_status: "Assigned", number: 2001 });
    expect(row(mapTask(records.tasks[0], ZONE))).toMatchObject({ rank: 2, state: "open", due_on: "2026-10-01" });
    expect(row(mapTask({ Id: "task-2", Priority: 9 }, ZONE)).rank).toBeNull();
  });

  it("call a status it has not said before unknown, and keep its word", () => {
    expect(row(mapJob({ Id: "job-2", Status: "Teleported" }, ZONE))).toMatchObject({ state: "unknown", source_status: "Teleported" });
    expect(row(mapInspection({ Id: "ins-2", Status: "Teleported" }, ZONE)).state).toBe("unknown");
    expect(row(mapTask({ Id: "task-2", TaskStatus: null }, ZONE))).toMatchObject({ state: "unknown", source_status: null });
  });

  it("keep a task's steps, and lose one that cannot be read rather than the task", () => {
    expect(row(mapTask(records.tasks[0], ZONE)).steps).toEqual([
      { rank: 1, name: "Ring the owner", done: true, done_on: "2026-09-20" },
      { rank: 2, name: "Send the offer", done: false, done_on: null },
    ]);
    expect(row(mapTask({ Id: "task-2", TaskChecklists: ["what", { Rank: 1, Name: "Ring" }] }, ZONE)).steps).toEqual([{ rank: 1, name: "Ring", done: false, done_on: null }]);
    expect(row(mapTask({ Id: "task-3", TaskChecklists: "none" }, ZONE)).steps).toEqual([]);
  });
});

describe("its dates and times", () => {
  it("take a date as its first ten characters", () => {
    expect(dateOnly("2026-10-20T00:00:00")).toBe("2026-10-20");
    expect(dateOnly(null)).toBeNull();
    expect(dateOnly("soon")).toBeNull();
  });

  it("read a time with no offset as the agency's own, summer and winter", () => {
    expect(instantIn("2026-10-20T10:00:00", ZONE)).toBe("2026-10-19T21:00:00.000Z");
    expect(instantIn("2026-06-20T10:00:00", ZONE)).toBe("2026-06-19T22:00:00.000Z");
    expect(instantIn("2026-10-20T02:00:00Z", ZONE)).toBe("2026-10-20T02:00:00Z");
    expect(instantIn("not a date", ZONE)).toBeNull();
  });

  it("read a booking as the agency's clock, ignoring the Z written on it", () => {
    expect(localClock("2026-10-20T09:00:00.0000000Z", ZONE)).toBe("2026-10-19T20:00:00.000Z");
    expect(localClock("2026-10-20T16:30:15", ZONE)).toBe("2026-10-20T03:30:15.000Z");
    expect(localClock("2026-10-20", ZONE)).toBeNull();
    expect(localClock(null, ZONE)).toBeNull();
    // When it was closed is an instant, and its Z means what it says.
    expect(row(mapInspection({ Id: "ins-2", StartTime: "2026-10-20T16:30:00.0000000Z", ClosedOn: "2026-10-20T08:30:00.0000000Z" }, ZONE))).toMatchObject({
      starts_at: "2026-10-20T03:30:00.000Z", closed_at: "2026-10-20T08:30:00.0000000Z",
    });
  });
});
