import { describe, expect, it } from "vitest";
import { STALE_ARREARS_DAYS, isStaleArrears, staleRows, staleTally } from "./stale";

// Invented tenancies and amounts.
const words = { system: "Sample PMS", money: (n: number) => `€${n}` };
const tenancy = { tenancyId: "t-1", unitId: "unit-1", address: "1 Example St, Sampleton VIC 3000", movedOutOn: "2026-08-03", daysSince: 95, ownerName: null };
const behind = { tenancyId: "t-2", unitId: "unit-2", address: "2 Example St, Sampleton VIC 3000", tenantName: "Mika", amount: 4200, daysBehind: 130, ownerName: "Noor" };

describe("isStaleArrears", () => {
  const row = { rule_key: "arrears" as const, task_id: null, days_behind: STALE_ARREARS_DAYS };
  it("is far behind with no arrears task, from the day it reaches the limit", () => {
    expect(isStaleArrears(row)).toBe(true);
    expect(isStaleArrears({ ...row, days_behind: STALE_ARREARS_DAYS - 1 })).toBe(false);
  });
  it("is never one somebody is working on, another rule's, or one with no days", () => {
    expect(isStaleArrears({ ...row, task_id: "k-1" })).toBe(false);
    expect(isStaleArrears({ ...row, rule_key: "final_report" })).toBe(false);
    expect(isStaleArrears({ ...row, days_behind: null })).toBe(false);
  });
});

describe("staleRows", () => {
  it("lists what to check, the longest open first, with what to put right", () => {
    const rows = staleRows({ tenancies: [tenancy], arrears: [behind] }, words);
    expect(rows.map((r) => r.id)).toEqual(["check_arrears:t-2", "check_tenancy:t-1"]);
    expect(rows[0]).toMatchObject({ place: "2 Example St, Sampleton", manager: "Noor", line: "Mika is 130 days behind (€4200) with no arrears task", clock: "130 days behind" });
    expect(rows[1]).toMatchObject({ manager: null, line: "Moved out 3 Aug and the tenancy is still active", fix: "Close the tenancy in Sample PMS, or correct the move-out date", clock: "95 days" });
  });

  it("still reads when the tenant's name or the amount is missing", () => {
    expect(staleRows({ tenancies: [], arrears: [{ ...behind, tenantName: null, amount: null }] }, words)[0].line).toBe("The tenant is 130 days behind with no arrears task");
  });
});

describe("staleTally", () => {
  it("counts each kind, and says 0 for none", () => {
    const rows = staleRows({ tenancies: [tenancy, { ...tenancy, tenancyId: "t-3" }], arrears: [behind] }, words);
    expect(staleTally(rows)).toBe("3 · 2 tenancies still open, 1 arrears");
    expect(staleTally(rows.filter((r) => r.id === "check_tenancy:t-1"))).toBe("1 · 1 tenancy still open");
    expect(staleTally([])).toBe("0");
  });
});
