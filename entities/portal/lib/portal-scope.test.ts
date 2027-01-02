import { beforeEach, describe, expect, it, vi } from "vitest";

// One client never reads another's rows through the portal (I2.332.2). The
// tables hold rows of two companies and the fake applies the filters, so a
// dropped or wrong scope returns the other company's row and fails.
vi.mock("@/kernel/data/supabase", async () => (await import("./testing/scoped-tables")).scopedSupabase());
// The other entities' questions stay real, running on the fake above.
vi.mock("@/entities/org", async () => vi.importActual<typeof import("@/entities/org/lib/directory")>("@/entities/org/lib/directory"));
vi.mock("@/entities/contacts", async () => ({
  ...(await vi.importActual<typeof import("@/entities/contacts/lib/staff-assignments")>("@/entities/contacts/lib/staff-assignments")),
  personCompanyTitle: async () => ({ data: null, error: null }),
  personCompanyLinkIds: vi.fn(),
  linkPersonToCompany: vi.fn(),
  setPersonCompanyTitle: vi.fn(),
}));
vi.mock("@/entities/time-off", () => ({
  getMemberLeave: async () => new Map(),
  getBalanceReviews: async () => new Map(),
  teamMemberIdsManagedBy: async () => [],
}));
vi.mock("@/entities/crm", () => ({
  invitePortalMemberCore: vi.fn(),
  resendPortalLinkCore: vi.fn(async () => ({ ok: true, message: "Sent." })),
  revokePortalMemberCore: vi.fn(async () => ({ ok: true, message: "Revoked." })),
  portalStatusesFor: async () => () => "active",
}));
vi.mock("@/kernel/audit/audit", () => ({ recordAudit: vi.fn() }));
vi.mock("@/kernel/identity/writes", () => ({ insertPeople: vi.fn(), updatePortalMembers: vi.fn(), updatePeople: vi.fn(), updateCompanies: vi.fn(), mergeCompanyMetadata: vi.fn() }));

import { revokePortalMemberCore } from "@/entities/crm";
import { assertInScope, portalRead } from "./data";
import { getPersonalProfile } from "./profile";
import { getAssignedTeam, getAssignedTeamMemberIds } from "./team";
import { actorOf, fail, resetTables, selects, tables, type Row } from "./testing/scoped-tables";
import { getAssignedLeaveDirectory } from "./time-off";
import { listCompanyUsers, revokeCompanyUser } from "./users";

const acme = actorOf("p-acme", { acme: "admin" });
const bolt = actorOf("p-bolt", { bolt: "admin" });
// Administers one company and only looks at the other.
const mixed = actorOf("p-mixed", { acme: "admin", bolt: "viewer" });
const both = actorOf("p-both", { acme: "admin", bolt: "admin" });

const member = (company: string, person: string) => ({
  id: `m-${person}`, company_id: company, person_id: person, role: "viewer", status: "active",
  people: { id: person, display_name: person, email: `${person}@client.test`, auth_user_id: null },
});
const placement = (company: string, staff: string, manager: string) => ({
  id: `a-${staff}`, company_id: company, team_member_id: staff, role_title: "Engineer", status: "active", client_visible: true,
  client_manager_person_id: manager,
  client_manager: { display_name: `name of ${manager}` },
  team_members: { people: { email: `${staff}@edge8.test`, phone: `phone of ${staff}` } },
});

beforeEach(() => {
  vi.clearAllMocks();
  resetTables({
    people: [
      { id: "p-acme", full_name: "Acme Contact", email: "p-acme@client.test" },
      { id: "p-bolt", full_name: "Bolt Contact", email: "p-bolt@client.test" },
    ],
    portal_members: [member("acme", "p-acme"), member("acme", "p-acme-2"), member("bolt", "p-bolt")],
    staff_assignments: [placement("acme", "tm-a", "p-acme"), placement("bolt", "tm-b", "p-bolt")],
    team_directory: [
      { id: "tm-a", person_id: "s-a", display_name: "An Le" },
      { id: "tm-b", person_id: "s-b", display_name: "Binh Vo" },
    ],
  });
});

describe("a person's own profile", () => {
  it("is their own row and never another person's", async () => {
    expect((await getPersonalProfile(acme))?.fullName).toBe("Acme Contact");
    expect((await getPersonalProfile(bolt))?.fullName).toBe("Bolt Contact");
    const { data } = await portalRead(acme, "people", "id").eq("id", "p-bolt");
    expect(data).toEqual([]);
    expect(await assertInScope(acme, "people", "p-bolt")).toBeNull();
    expect(await assertInScope(acme, "people", "p-acme")).toBe("p-acme");
  });

  it("raises when the read fails, rather than saying they are not on file", async () => {
    fail("people");
    await expect(getPersonalProfile(acme)).rejects.toThrow("own profile");
  });
});

describe("a company's portal users", () => {
  it("are that company's own", async () => {
    expect((await listCompanyUsers(acme, "acme"))?.map((u) => u.personId)).toEqual(["p-acme", "p-acme-2"]);
    expect(await listCompanyUsers(acme, "bolt")).toBeNull();
  });

  it("are listed one company at a time for somebody who administers two", async () => {
    expect((await listCompanyUsers(both, "acme"))?.map((u) => u.personId)).toEqual(["p-acme", "p-acme-2"]);
    expect((await listCompanyUsers(both, "bolt"))?.map((u) => u.personId)).toEqual(["p-bolt"]);
    expect(await revokeCompanyUser(both, { companyId: "acme", personId: "p-bolt" })).toMatchObject({ ok: false });
    expect(revokePortalMemberCore).not.toHaveBeenCalled();
  });

  it("are read only for the companies the actor administers, whatever the caller asks for", async () => {
    const { data } = await portalRead(mixed, "company_portal_members", "person_id");
    expect((data as unknown as Row[]).map((r) => r.company_id)).toEqual(["acme", "acme"]);
    const asked = await portalRead(mixed, "company_portal_members", "person_id").eq("company_id", "bolt");
    expect(asked.data).toEqual([]);
  });

  it("cannot be managed from another company", async () => {
    expect(await revokeCompanyUser(mixed, { companyId: "acme", personId: "p-bolt" })).toEqual({ ok: false, error: "Not a member of your company." });
    expect(revokePortalMemberCore).not.toHaveBeenCalled();
  });

  it("leave the person's own memberships scoped to the person", async () => {
    const { data } = await portalRead(acme, "portal_members", "person_id");
    expect((data as unknown as Row[]).map((r) => r.person_id)).toEqual(["p-acme"]);
  });
});

describe("the staff placed with a client", () => {
  it("come with their contact details, and another client's staff do not come at all", async () => {
    expect((await getAssignedTeam(acme)).map((m) => [m.name, m.email, m.phone])).toEqual([["An Le", "tm-a@edge8.test", "phone of tm-a"]]);
    expect((await getAssignedTeam(bolt)).map((m) => m.name)).toEqual(["Binh Vo"]);
  });

  it("leave out a placement that is hidden from the client or has ended", async () => {
    tables.staff_assignments.push(
      { ...placement("acme", "tm-hidden", "p-acme"), client_visible: false },
      { ...placement("acme", "tm-ended", "p-acme"), status: "ended" },
    );
    tables.team_directory.push({ id: "tm-hidden", person_id: "s-h", display_name: "Hidden" }, { id: "tm-ended", person_id: "s-e", display_name: "Ended" });
    expect((await getAssignedTeam(acme)).map((m) => m.name)).toEqual(["An Le"]);
    expect(await getAssignedTeamMemberIds(acme)).toEqual(["tm-a"]);
  });

  // What a client may see of a person is decided column by column.
  it("are read with the six contact columns and nothing else about the person", async () => {
    await getAssignedTeam(acme);
    expect(selects.filter((s) => s.table === "staff_assignments").map((s) => s.columns)).toEqual([
      "team_member_id, role_title, team_members!team_member_id(people:people!person_id(email, phone, avatar_url, city, state_province, country))",
    ]);
  });

  it("raise when the read fails, rather than showing no team or a team with no contact details", async () => {
    fail("staff_assignments");
    await expect(getAssignedTeam(acme)).rejects.toThrow("team placements");
    await expect(getAssignedTeamMemberIds(acme)).rejects.toThrow("assigned staff");
  });
});

describe("the client manager named beside a member's leave", () => {
  it("is this client's own, for a member placed with two clients", async () => {
    tables.staff_assignments = [placement("bolt", "tm-a", "p-bolt"), placement("acme", "tm-a", "p-acme")];
    expect((await getAssignedLeaveDirectory(acme)).map((r) => r.approverName)).toEqual(["name of p-acme"]);
    expect((await getAssignedLeaveDirectory(bolt)).map((r) => r.approverName)).toEqual(["name of p-bolt"]);
  });

  it("is named through this client's own placement, not another client's that names the same person", async () => {
    tables.staff_assignments.push({ ...placement("bolt", "tm-b", "p-acme"), client_manager: { display_name: "read through bolt" } });
    expect((await getAssignedLeaveDirectory(acme)).map((r) => r.approverName)).toEqual(["name of p-acme"]);
  });
});
