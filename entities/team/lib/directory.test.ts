import { beforeEach, describe, expect, it, vi } from "vitest";
import { answerOnlySelectedColumns, builderFor, calls, resetFake, script } from "@/kernel/data/testing/fake-company-os";
import { ReadFailure } from "@/kernel/data/read";
import { CURRENT_TEAM_STATUSES } from "@/kernel/identity/team-statuses";
import type { TeamActor } from "@/kernel/identity/team-auth";

vi.mock("@/kernel/data/supabase", () => ({
  companyOs: { from: (table: string) => builderFor(table) },
  companyOsUntyped: {},
}));

const { getDirectory, getMemberProfile, getOrgChart, getOwnApprovalPolicy, getOwnProfile } = await import("./data");
// What the pages hand in.
const { placesOfMembers } = await import("@/entities/org");

const actor = { personId: "p-1", teamMemberId: "tm-1" } as TeamActor;
const down = { error: { message: "down" } };
const harry = {
  id: "tm-1", person_id: "p-1", manager_id: null, work_location: "Huế", employment_type: "full_time", start_date: "2026-01-05", position_id: "pos-1", department_id: "d-1",
  people: { display_name: "Harry", full_name: "Nguyễn Văn Hiếu", preferred_name: "Harry", avatar_url: null, metadata: { hometown: "Huế" } },
};
const nameless = { ...harry, id: "tm-2", person_id: "p-2", manager_id: "tm-1", position_id: null, department_id: null, people: { full_name: null, preferred_name: null, avatar_url: null } };
const scriptPlaces = () => {
  script("positions", { data: [{ id: "pos-1", title: "Engineer" }] });
  script("departments", { data: [{ id: "d-1", name: "Delivery" }] });
};

beforeEach(() => {
  resetFake();
  answerOnlySelectedColumns();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("getDirectory", () => {
  // The directory shows the name on record (S.14: legalName). What this pins is
  // the one thing that choice could quietly change: a member with no name at all
  // keeps the directory's own placeholder, "—", rather than the kernel's
  // "Unnamed", which nothing else on the team screens uses.
  it("shows the name on record, and the directory's placeholder for a member with none", async () => {
    script("team_members", { data: [harry, nameless] });
    scriptPlaces();
    // Sorted by name, and "—" sorts first.
    expect(await getDirectory(placesOfMembers)).toEqual([
      { id: "tm-2", name: "—", avatarUrl: null, positionTitle: null, departmentName: null, location: "Huế", managerName: "Nguyễn Văn Hiếu" },
      { id: "tm-1", name: "Nguyễn Văn Hiếu", avatarUrl: null, positionTitle: "Engineer", departmentName: "Delivery", location: "Huế", managerName: null },
    ]);
    expect(calls[0].filters).toEqual([["in", "status", CURRENT_TEAM_STATUSES]]);
    expect(String(calls[0].columns)).not.toContain("email");
  });

  it("is empty when the members or their titles cannot be read", async () => {
    script("team_members", down, { data: [harry] });
    expect(await getDirectory(placesOfMembers)).toEqual([]);
    script("positions", down);
    script("departments", { data: [] });
    expect(await getDirectory(placesOfMembers)).toEqual([]);
  });
});

describe("getOrgChart", () => {
  it("answers each member with their title, department and manager", async () => {
    script("team_members", { data: [harry] });
    scriptPlaces();
    expect(await getOrgChart(placesOfMembers)).toEqual([
      {
        id: "tm-1", personId: "p-1", name: "Harry", legalName: "Nguyễn Văn Hiếu", avatarUrl: null, positionTitle: "Engineer", departmentName: "Delivery",
        location: "Huế", employmentType: "full_time", managerId: null,
      },
    ]);
  });

  it("raises when it cannot be read, so no blank chart is drawn", async () => {
    script("team_members", down);
    await expect(getOrgChart(placesOfMembers)).rejects.toThrow("down");
  });
});

describe("getMemberProfile", () => {
  it("answers a current colleague with the extras they wrote, and nobody for a leaver", async () => {
    script("team_members", { data: [harry] }, { data: [harry] }, { data: [] });
    script("people", { data: [{ id: "p-1", metadata: { hometown: "Huế" } }] });
    scriptPlaces();
    expect(await getMemberProfile("tm-1", placesOfMembers)).toMatchObject({ name: "Harry", fullName: "Nguyễn Văn Hiếu", positionTitle: "Engineer", startDate: "2026-01-05", hometown: "Huế" });
    expect(calls[0].filters).toContainEqual(["in", "status", CURRENT_TEAM_STATUSES]);
    expect(await getMemberProfile("tm-9", placesOfMembers)).toBeNull();
  });
});

describe("getOwnProfile", () => {
  it("answers the actor's own record, whatever their status, with the ids of nothing it looked up", async () => {
    script("team_members", { data: [{ ...harry, status: "notice" }] });
    scriptPlaces();
    const own = await getOwnProfile(actor, placesOfMembers);
    expect(own).toMatchObject({ id: "tm-1", status: "notice", positionTitle: "Engineer", departmentName: "Delivery", extras: { hometown: "Huế" } });
    expect(own).not.toHaveProperty("position_id");
    expect(own).not.toHaveProperty("department_id");
    expect(calls[0].filters).toEqual([["in", "id", ["tm-1"]]]);
  });

  it("is null when the record cannot be read", async () => {
    script("team_members", down);
    expect(await getOwnProfile(actor, placesOfMembers)).toBeNull();
  });
});

describe("getOwnApprovalPolicy", () => {
  it("follows the policy on the actor's own record", async () => {
    const policyOf = vi.fn(async (_teamMemberId: string) => ({ name: "Core", auto_approve: true }));
    expect(await getOwnApprovalPolicy(actor, policyOf)).toEqual({ policyName: "Core", autoApprove: true });
    expect(policyOf).toHaveBeenCalledWith("tm-1");
  });

  // Auto-approval is opt-in per policy, so not knowing must not approve anything.
  it("means manual approval with no policy, or when it cannot be read", async () => {
    const manual = { policyName: null, autoApprove: false };
    expect(await getOwnApprovalPolicy(actor, async () => null)).toEqual(manual);
    expect(await getOwnApprovalPolicy(actor, async () => Promise.reject(new ReadFailure("[time-off] request rules", "down")))).toEqual(manual);
  });
});
