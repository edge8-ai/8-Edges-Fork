import { describe, expect, it } from "vitest";
import { afterDeleting, contractDatesRefusal, contractStatus, currentContract, datesReadNote, isIsoDate, listedStatus, type ContractRow } from "./contracts-shared";

describe("contractStatus", () => {
  const c = { startsOn: "2025-07-07", endsOn: "2027-07-06" };

  it("is upcoming before the start, active through the end day, ended after it", () => {
    expect(contractStatus(c, "2025-07-06")).toBe("upcoming");
    expect(contractStatus(c, "2025-07-07")).toBe("active");
    expect(contractStatus(c, "2027-07-06")).toBe("active");
    expect(contractStatus(c, "2027-07-07")).toBe("ended");
  });

  it("never ends an open-ended contract", () => {
    expect(contractStatus({ startsOn: "2020-01-01", endsOn: null }, "2099-12-31")).toBe("active");
  });
});

describe("currentContract", () => {
  it("picks the active contract that started last when a renewal overlaps the old one", () => {
    const old = { startsOn: "2024-07-08", endsOn: "2026-12-31" };
    const renewal = { startsOn: "2026-12-01", endsOn: "2028-11-30" };
    expect(currentContract([old, renewal], "2026-12-18")).toBe(renewal);
  });

  it("takes the first in the list when two start on the same day, which is the newest upload", () => {
    const corrected = { startsOn: "2026-01-01", endsOn: "2026-12-31" };
    const first = { startsOn: "2026-01-01", endsOn: "2027-12-31" };
    expect(currentContract([corrected, first], "2026-12-18")).toBe(corrected);
  });

  it("is null when no contract is in force", () => {
    const ended = { startsOn: "2024-07-08", endsOn: "2024-09-06" };
    const later = { startsOn: "2027-01-01", endsOn: null };
    expect(currentContract([ended, later], "2026-12-18")).toBeNull();
  });
});

describe("listedStatus and afterDeleting", () => {
  const TODAY = "2026-12-22";
  const row = (id: string, startsOn: string, endsOn: string | null): ContractRow => ({ id, filename: `${id}.pdf`, startsOn, endsOn, submittedAt: "2026-12-01T03:00:00Z" });
  const later = row("later", "2027-01-01", null);
  const renewal = row("renewal", "2026-12-01", "2028-11-30");
  const old = row("old", "2024-07-08", "2026-12-31");
  const ended = row("ended", "2023-07-08", "2024-07-07");
  const all = [later, renewal, old, ended];

  it("calls a running contract Replaced once a newer one is the current one", () => {
    const current = currentContract(all, TODAY);
    expect(all.map((c) => listedStatus(c, current, TODAY))).toEqual(["upcoming", "active", "replaced", "ended"]);
  });

  it("says which contract is in force after a delete", () => {
    expect(afterDeleting(old, all, TODAY)).toMatch(/stays as it is/);
    expect(afterDeleting(renewal, all, TODAY)).toBe("old.pdf becomes the current contract.");
    expect(afterDeleting(renewal, [renewal, ended], TODAY)).toBe("No current contract is left.");
  });

  it("never names a current contract when there is none", () => {
    for (const c of [ended, later]) expect(afterDeleting(c, [later, ended], TODAY)).toMatch(/^There is no current contract/);
  });
});

describe("isIsoDate", () => {
  it("takes only real calendar dates", () => {
    expect(isIsoDate("2025-07-07")).toBe(true);
    expect(isIsoDate("2025-02-30")).toBe(false);
    expect(isIsoDate("07/07/2025")).toBe(false);
    expect(isIsoDate(null)).toBe(false);
  });
});

describe("datesReadNote", () => {
  const dates = { startsOn: "2025-07-07", endsOn: null, openEnded: true, read: true };

  it("asks for the start of an open-ended contract instead of calling it unreadable", () => {
    expect(datesReadNote({ ...dates, startsOn: null })).toMatch(/no end date.*start date could not be read/);
    expect(datesReadNote(dates)).toMatch(/^Dates read from the PDF/);
    expect(datesReadNote({ startsOn: null, endsOn: null, openEnded: false, read: false })).toMatch(/could not be read from this file/);
  });
});

describe("contractDatesRefusal", () => {
  it("needs a start, and an end unless open-ended, on or after the start", () => {
    expect(contractDatesRefusal("", null)).toMatch(/starts/);
    expect(contractDatesRefusal("2025-07-07", "")).toMatch(/ends/);
    expect(contractDatesRefusal("2025-07-07", "2025-07-01")).toMatch(/before the start/);
    expect(contractDatesRefusal("2025-07-07", "2025-07-07")).toBeNull();
    expect(contractDatesRefusal("2025-07-07", null)).toBeNull();
  });
});
