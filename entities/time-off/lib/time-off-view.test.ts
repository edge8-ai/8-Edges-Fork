import { describe, expect, it } from "vitest";
import type { LeaveBalance } from "./balance";
import { toPolicySummary, type PolicyDbRow } from "./policy";
import { balanceFacts, dayBefore, daysByType, earnedLine, leaveRings, outByDay, ownByDay, splitRequests, tracksLeaveByType, type OwnLeaveRow } from "./time-off-view";

const balance = (over: Partial<LeaveBalance>): LeaveBalance =>
  ({
    remainingHours: 16,
    openingHours: 0,
    accruedPolicyYearHours: 16,
    adjustedPolicyYearHours: 0,
    usedPolicyYearHours: 0,
    pendingHours: 0,
    bookedHours: 0,
    nextAccrual: { date: "2026-10-31", hours: 8 },
    nextCapCheck: { date: "2027-01-01", atRiskHours: 16 },
    tier: { hoursPerYear: 96, hoursPerPeriod: 8 },
    ...over,
  }) as LeaveBalance;

describe("balanceFacts", () => {
  it("reads days from hours and names the last day before the year-end check", () => {
    const f = balanceFacts(balance({}), 8, 0);
    expect(f).toMatchObject({ available: 2, earned: 2, taken: 0, ratePerYear: 12 });
    expect(f.next).toEqual({ days: 1, date: "2026-10-31" });
    expect(f.useBy).toEqual({ date: "2026-12-31", atRiskDays: 2, carries: "nothing carries into 2027" });
  });

  it("takes booked days out of what is free to book, and out of what the year-end would forfeit", () => {
    const f = balanceFacts(balance({ bookedHours: 8 }), 8, 0);
    expect(f).toMatchObject({ available: 1, hoursAvailable: 8, booked: 1 });
    expect(f.useBy).toMatchObject({ date: "2026-12-31", atRiskDays: 1 });
  });

  it("has no use-by date once every day at risk is booked", () => {
    expect(balanceFacts(balance({ bookedHours: 16 }), 8, 0)).toMatchObject({ available: 0, useBy: null });
  });

  it("says how much of the days at risk is still to come", () => {
    const f = balanceFacts(balance({ nextCapCheck: { date: "2027-01-01", atRiskHours: 40, comingHours: 24 } }), 8, 8);
    expect(f.useBy).toMatchObject({ atRiskDays: 5, comingDays: 3 });
    expect(balanceFacts(balance({}), 8, 0).useBy).not.toHaveProperty("comingDays");
  });

  it("goes negative when more is booked than has accrued", () => {
    expect(balanceFacts(balance({ bookedHours: 24 }), 8, 0).available).toBe(-1);
  });

  it("has no use-by date when nothing is at risk", () => {
    expect(balanceFacts(balance({ nextCapCheck: { date: "2027-01-01", atRiskHours: 0 } }), 8, null).useBy).toBeNull();
  });

  it("says how much carries when the policy lets some carry", () => {
    const at = balance({ nextCapCheck: { date: "2027-01-01", atRiskHours: 8 } });
    expect(balanceFacts(at, 8, 8).useBy?.carries).toBe("1 day carries into 2027");
    expect(balanceFacts(at, 8, 120).useBy?.carries).toBe("15 days carry into 2027");
  });

  // O1.172: a given-back day is in the balance, so it is in what was earned too.
  it("counts a correction in what was earned, so what is left never passes it", () => {
    const f = balanceFacts(balance({ openingHours: 8, accruedPolicyYearHours: 0, adjustedPolicyYearHours: 8 }), 8, 8);
    expect(f).toMatchObject({ available: 2, earned: 2 });
  });
});

describe("earnedLine", () => {
  const text = (...a: Parameters<typeof earnedLine>) => {
    const l = earnedLine(...a);
    return `${l.before}${l.value ?? ""}${l.after}`;
  };

  it("names only the parts that are not zero", () => {
    expect(text(0, 4, 0)).toBe("Earned 4 this year");
    expect(text(1, 3, 0)).toBe("Earned 4 this year · 1 carried in + 3 accrued");
    expect(text(1, 3, 1)).toBe("Earned 5 this year · 1 carried in + 3 accrued + 1 added");
    expect(text(0, 3, -1)).toBe("Earned 2 this year · 3 accrued − 1 taken off");
  });

  it("reads as a starting balance before the year's first posting", () => {
    expect(text(1, 0, 0)).toBe("1 to start the year · 1 carried in");
    expect(text(1, 0, 1)).toBe("2 to start the year · 1 carried in + 1 added");
    expect(text(0, 0, 0)).toBe("Nothing earned yet this year");
  });

  it("says when last year's leave was taken ahead", () => {
    expect(text(-1, 0, 0)).toBe("Nothing earned yet this year · 1 taken ahead last year");
    expect(text(-1, 1, 0)).toBe("Earned 0 this year · 1 accrued − 1 taken ahead last year");
  });
});

describe("dayBefore", () => {
  it("crosses a year boundary as a calendar date", () => {
    expect(dayBefore("2027-01-01")).toBe("2026-12-31");
  });
});

describe("outByDay", () => {
  const spans = [
    { personId: "p1", name: "Teammate One", start: "2026-10-09", end: "2026-10-12" },
    { personId: "me", name: "The Viewer", start: "2026-10-09", end: "2026-10-09" },
    { personId: "p2", name: "Teammate Two", start: "2026-11-23", end: "2026-11-25" },
  ];

  it("lists teammates on working days only, never the viewer", () => {
    const map = outByDay(spans, "2026-10-01", "2026-10-31", new Set(), "me");
    expect(map["2026-10-09"]).toEqual(["Teammate One"]);
    expect(map["2026-10-10"]).toBeUndefined();
    expect(map["2026-10-12"]).toEqual(["Teammate One"]);
  });

  it("skips a closed holiday and clips to the window", () => {
    const map = outByDay(spans, "2026-11-01", "2026-11-24", new Set(["2026-11-24"]), "me");
    expect(map["2026-11-23"]).toEqual(["Teammate Two"]);
    expect(map["2026-11-24"]).toBeUndefined();
    expect(map["2026-11-25"]).toBeUndefined();
  });
});

const row = (over: Partial<OwnLeaveRow>): OwnLeaveRow => ({
  id: "r", leaveType: "vacation", status: "approved", startDate: "2026-10-19", endDate: "2026-10-20", isHalfDay: false, reason: null, days: null, bookedOn: "2026-10-01", ...over,
});

describe("ownByDay", () => {
  it("draws live leave by type and leaves cancelled leave off", () => {
    const map = ownByDay([row({}), row({ id: "c", status: "cancelled", startDate: "2026-10-21", endDate: "2026-10-21" }), row({ id: "w", status: "requested", leaveType: "sick", startDate: "2026-10-22", endDate: "2026-10-22" })], new Set());
    expect(map["2026-10-19"]).toEqual({ type: "vacation", pending: false });
    expect(map["2026-10-21"]).toBeUndefined();
    expect(map["2026-10-22"]).toEqual({ type: "sick", pending: true });
  });
});

describe("daysByType", () => {
  it("counts approved and taken days since the policy year began", () => {
    const totals = daysByType([row({}), row({ id: "old", endDate: "2025-12-31", startDate: "2025-12-30" }), row({ id: "s", leaveType: "sick", days: 0.5 })], "2026-01-01", []);
    expect(totals).toEqual({ vacation: 2, sick: 0.5 });
  });
});

describe("splitRequests", () => {
  it("puts waiting requests apart from decided ones", () => {
    const { pending, history } = splitRequests([{ status: "requested" }, { status: "approved" }, { status: "cancelled" }]);
    expect(pending).toHaveLength(1);
    expect(history).toHaveLength(2);
  });
});

const policy = (over: Partial<PolicyDbRow>) =>
  toPolicySummary({
    id: "p", name: "A policy", auto_approve: false, policy_text: null, year_basis: "calendar",
    accrual_cadence: "monthly", tiers: [{ fromYear: 1, hoursPerYear: 96 }], hours_per_day: 8,
    min_increment_hours: 4, carry_cap_hours: null, bank_leave_types: ["vacation"],
    honour_imported_balance: false, counts_from: "probation_end", leave_types: [], ...over,
  });
const OWN_TYPES = [
  { type: "vacation", label: "Annual leave" },
  { type: "sick", label: "Sick leave" },
  { type: "sick_social_insurance", label: "SI-covered sick leave" },
  { type: "wedding", label: "Wedding leave" },
  { type: "bereavement", label: "Bereavement" },
];

describe("leaveRings", () => {
  const facts = balanceFacts(balance({}), 8, 0);

  it("draws one balance ring when two types share it, and says which of the rest use it", () => {
    const rings = leaveRings(policy({ bank_leave_types: ["vacation", "sick"], leave_types: OWN_TYPES }), facts, { sick: 1 });
    expect(rings.map((r) => [r.label, r.value, r.sub])).toEqual([
      ["Annual leave", "2", "2 of 2 earned left · sick leave uses it too"],
      ["Sick leave", "1", "1 day taken this year · uses your annual leave"],
      ["SI-covered sick leave", "0", "None taken this year · never uses your annual leave"],
      ["Bereavement", "0", "None taken this year · never uses your annual leave"],
    ]);
  });

  it("says how far ahead someone is, and when nothing is earned yet, instead of a negative or empty count", () => {
    const main = (over: Partial<LeaveBalance>) =>
      leaveRings(policy({ bank_leave_types: ["vacation", "sick"], leave_types: OWN_TYPES }), balanceFacts(balance(over), 8, 0), {})[0].sub;
    expect(main({ remainingHours: -8 })).toBe("1 day ahead of what you have earned · sick leave uses it too");
    expect(main({ remainingHours: 0, accruedPolicyYearHours: 0 })).toBe("Nothing earned yet · sick leave uses it too");
  });

  it("gives no ring to a type the policy no longer offers, even with leave taken under it", () => {
    const rings = leaveRings(policy({ bank_leave_types: ["vacation", "sick"], leave_types: OWN_TYPES }), facts, { personal: 2, wedding: 3 });
    expect(rings.map((r) => r.type)).toEqual(["vacation", "sick", "wedding", "sick_social_insurance"]);
  });

  it("keeps the usual rings, with the next posting, for a policy that lists no types", () => {
    const rings = leaveRings(policy({}), facts, {});
    expect(rings.map((r) => r.type)).toEqual(["vacation", "sick", "personal", "bereavement"]);
    expect(rings[0].sub).toMatch(/^2 of 2 earned left · \+1 on .+ · 12 a year$/);
    expect(rings[1].sub).toBe("None taken this year · never uses your vacation");
  });
});

describe("tracksLeaveByType", () => {
  // The shapes production holds: a one-type bank that accrues, a policy that
  // lists its own types, a pooled PTO bank, and a policy that accrues nothing.
  it("is true for a bank of one type that accrues, where every other type is counted on its own", () => {
    expect(tracksLeaveByType(policy({}))).toBe(true);
  });

  it("is true for a policy that lists its own types, even when two of them share the balance", () => {
    expect(tracksLeaveByType(policy({ bank_leave_types: ["vacation", "sick"], leave_types: OWN_TYPES }))).toBe(true);
  });

  it("is false for a pooled PTO bank, where the types share one balance", () => {
    expect(tracksLeaveByType(policy({ accrual_cadence: "semi_monthly", bank_leave_types: ["vacation", "sick", "personal"] }))).toBe(false);
  });

  it("is false for a policy that accrues nothing, and with no policy at all", () => {
    expect(tracksLeaveByType(policy({ accrual_cadence: "none", tiers: [] }))).toBe(false);
    expect(tracksLeaveByType(null)).toBe(false);
  });
});
