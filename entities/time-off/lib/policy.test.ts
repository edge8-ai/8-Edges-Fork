import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { LEAVE_TYPES, midSentence } from "./leave";
import { leaveTypeName, offeredLeaveTypes, overLimitNote, parseLeaveTypes, recordableLeaveTypes } from "./policy";

const own = parseLeaveTypes([
  { type: "vacation", label: "Annual leave", note: "Anything personal" },
  { type: "sick", label: "Sick leave", note: "" },
  { type: "wedding", label: "Wedding leave", note: "3 paid days", days: 3 },
]);

describe("LEAVE_TYPES", () => {
  it("matches the types the database accepts", () => {
    const sql = fs.readFileSync(path.join(process.cwd(), "supabase/migrations/20261230090000_leave_types_per_policy.sql"), "utf8");
    const checks = [...sql.matchAll(/check \(\s*leave_type in \(([^)]*)\)/gi)].map((m) => [...m[1].matchAll(/'([a-z_]+)'/g)].map((t) => t[1]).sort());
    expect(checks.length).toBeGreaterThan(0);
    for (const accepted of checks) expect(accepted).toEqual([...LEAVE_TYPES].sort());
  });
});

describe("offeredLeaveTypes", () => {
  it("offers the policy's own list, in its order and under its names", () => {
    expect(offeredLeaveTypes(own).map((o) => o.label)).toEqual(["Annual leave", "Sick leave", "Wedding leave"]);
  });

  it("keeps the standard eight for a policy that lists none, without the types added for one policy", () => {
    const types = offeredLeaveTypes([]).map((o) => o.type);
    expect(types).toEqual(["vacation", "sick", "personal", "parental", "bereavement", "unpaid", "public_holiday", "other"]);
    expect(offeredLeaveTypes(null).map((o) => o.type)).toEqual(types);
  });
});

describe("parseLeaveTypes", () => {
  it("reads a list it cannot trust as none: a type the database refuses, a type listed twice, or no list", () => {
    expect(parseLeaveTypes([{ type: "vacation", label: "Annual leave" }, { type: "sabbatical", label: "Sabbatical" }])).toEqual([]);
    expect(parseLeaveTypes([{ type: "sick", label: "Sick" }, { type: "sick", label: "Sick again" }])).toEqual([]);
    expect(parseLeaveTypes(null)).toEqual([]);
  });
});

describe("recordableLeaveTypes", () => {
  it("adds a type to the standard ones only for a person whose policy lists it", () => {
    const standard = offeredLeaveTypes([]).map((o) => o.type);
    expect([...recordableLeaveTypes([])].sort()).toEqual([...standard].sort());
    expect(recordableLeaveTypes(null)).toEqual(recordableLeaveTypes([]));
    expect(recordableLeaveTypes(own)).toContain("wedding");
    expect(recordableLeaveTypes(own)).toContain("personal");
    expect(recordableLeaveTypes(own)).not.toContain("sick_social_insurance");
  });
});

describe("leaveTypeName", () => {
  it("uses the policy's name, and the usual one for past leave of a type it dropped", () => {
    expect(leaveTypeName("vacation", own)).toBe("Annual leave");
    expect(leaveTypeName("personal", own)).toBe("Personal");
    expect(leaveTypeName("vacation", [])).toBe("Vacation");
  });
});

describe("overLimitNote", () => {
  it("speaks only when the request is longer than the paid days the type gives", () => {
    const wedding = own.find((o) => o.type === "wedding");
    expect(overLimitNote(wedding, 4)).toBe("Wedding leave gives 3 paid days. You are asking for 4.");
    expect(overLimitNote(wedding, 3)).toBeNull();
    expect(overLimitNote(own[0], 30)).toBeNull();
  });
});

describe("midSentence", () => {
  it("lowers an ordinary first letter and leaves initials alone", () => {
    expect(midSentence("Annual leave")).toBe("annual leave");
    expect(midSentence("SI-covered sick leave")).toBe("SI-covered sick leave");
  });
});
