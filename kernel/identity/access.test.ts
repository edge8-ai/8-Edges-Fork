import { afterEach, describe, expect, it } from "vitest";

import { buildAccess, kernelRoles, type AccessFacts } from "@/kernel/identity/access";
import { registerAccessContributions, resetAccessContributions } from "@/kernel/identity/access-contributions";
import type { PermissionRegistry } from "@/kernel/identity/permission-declaration";
import { registerPermissionRegistry } from "@/kernel/identity/permission-registry";
import type { RolePermission } from "@/kernel/identity/access-model";

// The resolver's own rules: which roles the kernel's tables give a person, and
// how those roles, the entities' registered facts and the roles' permissions
// add up to what a person may do. The permission source is injected, so these
// cases need no database.

afterEach(() => resetAccessContributions());

const nobody: AccessFacts = {
  personId: "p-1",
  teamMemberId: null,
  isAdmin: false,
  isSuperAdmin: false,
  employmentType: null,
  directReportPersonIds: [],
  isApprover: false,
  isPortalMember: false,
  portalCompanyIds: [],
  assignedRoles: [],
  isLeaver: false,
};
const member: AccessFacts = { ...nobody, teamMemberId: "tm-1", employmentType: "full_time" };

const keys = (f: AccessFacts) => kernelRoles(f).map((r) => r.role).sort();

describe("kernelRoles", () => {
  it("gives nothing to someone on no register", () => {
    expect(keys(nobody)).toEqual([]);
  });

  it("makes a team member on any engagement but contract a Team member, and contract a Contractor", () => {
    expect(keys(member)).toEqual(["team-member"]);
    expect(keys({ ...member, employmentType: "part_time" })).toEqual(["team-member"]);
    expect(keys({ ...member, employmentType: "intern" })).toEqual(["team-member"]);
    expect(keys({ ...member, employmentType: "contract" })).toEqual(["contractor"]);
  });

  it("makes someone with direct reports a Manager, and says why", () => {
    const roles = kernelRoles({ ...member, directReportPersonIds: ["p-2", "p-3"] });
    expect(roles).toContainEqual({ role: "manager", because: "2 people report to them" });
  });

  it("gives Revenue and Finance only through a grant, never from a team_members flag (AE.3)", () => {
    expect(keys(member)).toEqual(["team-member"]);
    const granted = [{ role: "revenue", because: "was granted it: migrated from team_members.permissions" }];
    expect(keys({ ...member, assignedRoles: granted })).toEqual(["revenue", "team-member"]);
  });

  it("gives an admin Admin, and a sensitive-cleared admin Super Admin as well", () => {
    expect(keys({ ...nobody, isAdmin: true })).toEqual(["admin"]);
    expect(keys({ ...nobody, isAdmin: true, isSuperAdmin: true })).toEqual(["admin", "super-admin"]);
  });

  it("adds every role granted in Settings, Access, with the grant's reason", () => {
    const roles = kernelRoles({ ...member, assignedRoles: [{ role: "reimbursement-payer", because: "granted by Dave: pays approved claims" }] });
    expect(roles).toContainEqual({ role: "reimbursement-payer", because: "granted by Dave: pays approved claims" });
  });

  it("makes a member of a client company a Client user", () => {
    expect(keys({ ...nobody, isPortalMember: true, portalCompanyIds: ["c-acme"] })).toEqual(["client-user"]);
    // Four live memberships name no company; their holders reach the portal today.
    expect(keys({ ...nobody, isPortalMember: true })).toEqual(["client-user"]);
  });
});

const perms: RolePermission[] = [
  { role: "team-member", permission: "surface.team", scope: "all" },
  { role: "team-member", permission: "time-off.approve", scope: "own" },
  { role: "manager", permission: "time-off.approve", scope: "team" },
  { role: "coach", permission: "coaching.roster", scope: "team" },
  { role: "team-member", permission: "team.clients", scope: "clients" },
];
const source = async (roles: readonly string[]) => perms.filter((p) => roles.includes(p.role));

describe("buildAccess", () => {
  it("refuses to resolve before the entities' facts are registered", async () => {
    await expect(buildAccess(member, source)).rejects.toThrow(/not registered/);
  });

  it("adds the entities' implied roles to the kernel's, and their reach to the scopes", async () => {
    registerAccessContributions([
      {
        impliers: [{ role: "coach", because: "coaches at least one person", holds: async () => true }],
        reach: [
          { scope: "team", ids: async () => ["p-coachee"] },
          { scope: "clients", ids: async () => ["c-acme"] },
        ],
      },
    ]);
    const access = await buildAccess({ ...member, directReportPersonIds: ["p-report"] }, source);
    expect(access.roles.map((r) => r.role).sort()).toEqual(["coach", "manager", "team-member"]);
    // A manager's team reaches their report; a coach's team reaches their coachee too.
    expect(access.may("time-off.approve", { person: "p-report" })).toBe(true);
    expect(access.may("coaching.roster", { person: "p-coachee" })).toBe(true);
    expect(access.may("team.clients", { company: "c-acme" })).toBe(true);
    expect(access.may("team.clients", { company: "c-other" })).toBe(false);
  });

  it("asks the permission source only for the roles the person holds", async () => {
    registerAccessContributions([]);
    let asked: readonly string[] = [];
    await buildAccess(member, async (roles) => ((asked = roles), []));
    expect(asked).toEqual(["team-member"]);
  });

  it("does not ask an entity about someone with no person record, and still resolves the kernel's roles", async () => {
    registerAccessContributions([{ impliers: [{ role: "coach", because: "x", holds: async () => { throw new Error("must not be asked"); } }] }]);
    const access = await buildAccess({ ...nobody, personId: null, isAdmin: true }, async () => []);
    expect(access.roles.map((r) => r.role)).toEqual(["admin"]);
  });

  it("refuses when an entity's fact cannot be read", async () => {
    registerAccessContributions([{ impliers: [{ role: "coach", because: "x", holds: async () => { throw new Error("read failed"); } }] }]);
    await expect(buildAccess(member, source)).rejects.toThrow(/read failed/);
  });
});

// O1.159: someone who has left the team holds what a forLeavers fact gives
// them and nothing else, whatever was granted to them while they worked here.
describe("buildAccess for a leaver", () => {
  // Every fact a person can still carry after leaving: an Admin grant by email,
  // a live grant from Settings, Access, a request still waiting on them, and
  // the reports a stale team record once gave them.
  const leaver: AccessFacts = {
    ...nobody,
    isAdmin: true,
    isSuperAdmin: true,
    isApprover: true,
    directReportPersonIds: ["p-report"],
    assignedRoles: [{ role: "revenue", because: "was granted it: migrated from team_members.permissions" }],
    isLeaver: true,
  };
  const leaverSource = async (roles: readonly string[]): Promise<RolePermission[]> =>
    [
      { role: "revenue", permission: "crm.pipeline", scope: "all" as const },
      { role: "admin", permission: "surface.admin", scope: "all" as const },
      { role: "approver", permission: "approvals.decide", scope: "own" as const },
      { role: "leaver", permission: "reimbursements.owed", scope: "own" as const },
      { role: "coach", permission: "coaching.roster", scope: "team" as const },
      { role: "client-user", permission: "portal.home", scope: "clients" as const },
    ].filter((p) => roles.includes(p.role));

  it("holds no kernel role and no grant, so a grant nobody revoked does nothing", async () => {
    registerAccessContributions([]);
    const access = await buildAccess(leaver, leaverSource);
    expect(access.roles).toEqual([]);
    expect(access.may("crm.pipeline")).toBe(false);
    expect(access.may("surface.admin")).toBe(false);
    expect(access.may("approvals.decide")).toBe(false);
  });

  it("asks only the facts marked forLeavers, and holds what they give", async () => {
    registerAccessContributions([
      {
        impliers: [
          { role: "leaver", because: "is still owed a claim", forLeavers: true, holds: async (s) => s.isLeaver },
          { role: "coach", because: "x", holds: async () => { throw new Error("must not be asked about a leaver"); } },
        ],
        reach: [{ scope: "team", ids: async () => { throw new Error("must not widen a leaver's team"); } }],
      },
    ]);
    const access = await buildAccess(leaver, leaverSource);
    expect(access.roles.map((r) => r.role)).toEqual(["leaver"]);
    expect(access.may("reimbursements.owed")).toBe(true);
    expect(access.may("coaching.roster", { person: "p-report" })).toBe(false);
  });

  it("tells a forLeavers fact the leaver holds no admin standing", async () => {
    let seen: boolean | null = null;
    registerAccessContributions([{ impliers: [{ role: "leaver", because: "x", forLeavers: true, holds: async (s) => ((seen = s.isAdmin), true) }] }]);
    await buildAccess(leaver, leaverSource);
    expect(seen).toBe(false);
  });

  it("keeps Client user, which follows a client relationship they have now", async () => {
    registerAccessContributions([]);
    const access = await buildAccess({ ...leaver, isPortalMember: true, portalCompanyIds: ["c-acme"] }, leaverSource);
    expect(access.roles.map((r) => r.role)).toEqual(["client-user"]);
    expect(access.may("portal.home", { company: "c-acme" })).toBe(true);
    expect(access.may("crm.pipeline")).toBe(false);
  });

  it("holds nothing once the fact behind the Leaver role is gone", async () => {
    registerAccessContributions([{ impliers: [{ role: "leaver", because: "x", forLeavers: true, holds: async () => false }] }]);
    const access = await buildAccess(leaver, leaverSource);
    expect(access.roles).toEqual([]);
    expect(access.may("reimbursements.owed")).toBe(false);
  });

  it("does not ask a forLeavers fact about someone on the team any less", async () => {
    registerAccessContributions([{ impliers: [{ role: "leaver", because: "x", forLeavers: true, holds: async (s) => s.isLeaver }] }]);
    const access = await buildAccess(member, leaverSource);
    expect(access.roles.map((r) => r.role)).toEqual(["team-member"]);
  });
});

describe("buildAccess for a Super Admin", () => {
  // Decided 2026-10-29: a Super Admin may act as anything. Every atom the
  // deployment installs is theirs at every reach, so a new entity's pages open
  // to them without anyone adding its atoms to a bundle.
  const atom = (owner: string) => ({ owner, sentence: "x", holders: [] });
  const registry = {
    atoms: {
      "replenishment.work": atom("replenishment"),
      "people.pay": atom("kernel"),
      "boards.open": atom("boards"),
      "reimbursements.check": atom("reimbursements"),
      "reimbursements.approve": atom("reimbursements"),
      "reimbursements.pay": atom("reimbursements"),
      "reimbursements.decide-own": atom("reimbursements"),
    },
  } as unknown as PermissionRegistry;

  it("holds every installed atom at every reach, whatever its roles' rows say", async () => {
    registerAccessContributions([]);
    registerPermissionRegistry(registry);
    const access = await buildAccess({ ...nobody, isAdmin: true, isSuperAdmin: true }, async () => []);
    expect(access.may("replenishment.work")).toBe(true);
    expect(access.may("boards.open", { person: "p-someone-else" })).toBe(true);
    expect(access.permissions()).toEqual(["boards.open", "people.pay", "replenishment.work"]);
  });

  it("keeps the money duties with their roles, so one person cannot check, approve and pay a claim by rank", async () => {
    registerAccessContributions([]);
    registerPermissionRegistry(registry);
    const access = await buildAccess({ ...nobody, isAdmin: true, isSuperAdmin: true }, async () => []);
    for (const duty of ["reimbursements.check", "reimbursements.approve", "reimbursements.pay", "reimbursements.decide-own"]) {
      expect(access.may(duty)).toBe(false);
    }
    const granted = await buildAccess(
      { ...nobody, isAdmin: true, isSuperAdmin: true, assignedRoles: [{ role: "finance", because: "granted" }] },
      async (roles) => (roles.includes("finance") ? [{ role: "finance", permission: "reimbursements.check", scope: "all" }] : []),
    );
    expect(granted.may("reimbursements.check")).toBe(true);
  });

  it("still refuses an atom no installed area declares, so a typo is never a pass", async () => {
    registerAccessContributions([]);
    registerPermissionRegistry(registry);
    const access = await buildAccess({ ...nobody, isAdmin: true, isSuperAdmin: true }, async () => []);
    expect(access.may("replenishment.wrok")).toBe(false);
  });

  it("gives an Admin who is not a Super Admin nothing beyond their rows", async () => {
    registerAccessContributions([]);
    registerPermissionRegistry(registry);
    const access = await buildAccess({ ...nobody, isAdmin: true }, async () => []);
    expect(access.may("replenishment.work")).toBe(false);
    expect(access.permissions()).toEqual([]);
  });
});
