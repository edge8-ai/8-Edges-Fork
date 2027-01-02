import { beforeEach, describe, expect, it, vi } from "vitest";
import { builderFor, calls, resetFake, script } from "@/kernel/data/testing/fake-company-os";

// What crm asks about the team: who can be given work, who an agreement can be
// prepared for, whose names an action may carry, and who may not be invited to
// the client portal because they are staff.
vi.mock("@/kernel/data/supabase", () => ({ supabase: {}, companyOs: { from: (table: string) => builderFor(table) } }));
vi.mock("@/kernel/audit/audit", () => ({ recordAudit: vi.fn() }));
vi.mock("@/kernel/messaging/email", () => ({ sendTransactionalEmail: vi.fn() }));
vi.mock("@/kernel/identity/access-of-person", () => ({ holdsSurfaceAdmin: async () => false }));
vi.mock("@/kernel/identity/session", () => ({ mintVerifyLink: vi.fn() }));
vi.mock("@/kernel/approvals/requests", () => ({ openApproval: vi.fn(async () => ({ ok: true })) }));
vi.mock("@/kernel/identity/person-by-email", () => ({ peopleByEmail: vi.fn(), personIdForEmail: vi.fn(), personIdForEmailOrNull: vi.fn(async () => "p-admin") }));
vi.mock("@/entities/contacts", () => ({ personCompanyLinkIds: vi.fn(), contactLinksOfCompany: vi.fn() }));
vi.mock("@/entities/client-programs", () => ({ recordDocument: vi.fn(), uploadAgreementBytes: vi.fn(async () => ({ ok: true, path: "team/m1/a.md" })) }));

const { listAssignablePeople } = await import("./people-options");
const { listTeamMemberSigners, prepareAgreement } = await import("./agreement-prepare");
const { loadPortalTarget } = await import("./portal-invite");
const { rosterNames } = await import("./meeting-actions/sources");

const down = { error: { message: "db down" } };
const person = (id: string, full_name: string, archived_at: string | null = null) => ({ id, full_name, email: `${id}@example.test`, archived_at });

beforeEach(() => {
  resetFake();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("listAssignablePeople", () => {
  it("lists each person on the team once, archived people left out", async () => {
    script("team_members", { data: [{ person: person("p1", "Bo") }, { person: person("p1", "Bo") }, { person: person("p2", "Ana") }, { person: person("p3", "Cam", "2026-01-01") }] });
    expect(await listAssignablePeople()).toEqual([{ id: "p2", name: "Ana" }, { id: "p1", name: "Bo" }]);
  });

  it("is empty when the team cannot be read", async () => {
    script("team_members", down);
    expect(await listAssignablePeople()).toEqual([]);
  });
});

it("rosterNames raises on a failed read, because no names would leave every action without an owner", async () => {
  script("team_members", down);
  await expect(rosterNames()).rejects.toThrow("db down");
});

describe("listTeamMemberSigners", () => {
  it("offers active members, says who is a contractor, and sends no address", async () => {
    script(
      "team_members",
      { data: [{ id: "m1", people: person("p1", "Bo") }, { id: "m2", people: person("p2", "Ana") }] },
      { data: [{ id: "m1", employment_type: "contract" }, { id: "m2", employment_type: "full_time" }] },
    );
    expect(await listTeamMemberSigners()).toEqual([{ id: "m2", name: "Ana", contractor: false }, { id: "m1", name: "Bo", contractor: true }]);
    expect(calls[0].filters).toEqual([["in", "status", ["active"]]]);
  });

  it("is empty when the employment types cannot be read, rather than calling a contractor an employee", async () => {
    script("team_members", { data: [{ id: "m1", people: person("p1", "Bo") }] }, down);
    expect(await listTeamMemberSigners()).toEqual([]);
  });
});

describe("loadPortalTarget", () => {
  const contact = { data: [{ id: "p1", email: "P1@example.test", auth_user_id: null, archived_at: null }] };

  it("refuses somebody on the team, and somebody whose team standing cannot be read", async () => {
    script("people", contact, contact);
    script("team_members", { data: [{ person_id: "p1" }] }, down);
    expect(await loadPortalTarget("p1")).toMatchObject({ error: expect.stringMatching(/Edge8 team member/) });
    expect(await loadPortalTarget("p1")).toEqual({ error: "db down" });
  });

  it("answers a contact who is not on the team, staff statuses being the ones asked about", async () => {
    script("people", contact);
    script("team_members", { data: [] });
    expect(await loadPortalTarget("p1")).toEqual({ target: { personId: "p1", email: "p1@example.test", authUserId: null } });
    expect(calls.find((c) => c.table === "team_members")?.filters).toContainEqual(["in", "status", ["active", "on_leave", "notice", "pre_start"]]);
  });
});

describe("prepareAgreement for a team member", () => {
  const TM = "11111111-1111-4111-8111-111111111111";
  const input = {
    type: "employee" as const,
    teamMemberId: TM,
    signerTitle: "Engineer",
    filename: "a.md",
    contentBase64: Buffer.from("# Agreement").toString("base64"),
    title: "Employment agreement",
    preparedBy: "admin@example.test",
  };
  const membership = () => script("team_members", { data: [{ id: TM, person_id: "p1" }] }, { data: [{ id: TM, employment_type: "contract" }] });

  it("records it for their person, and warns when they are a contractor with no login", async () => {
    membership();
    script("people", { data: [person("p1", "Ana")] }, { data: [{ id: "p1", auth_user_id: null }] });
    script("agreements", { data: { id: "a1" } });
    const done = await prepareAgreement(input);
    expect(done).toMatchObject({ ok: true, agreementId: "a1", warnings: [expect.stringMatching(/is a contract/), expect.stringMatching(/no login yet/)] });
    expect(calls.find((c) => c.table === "agreements")?.payloads[0]).toMatchObject({ team_member_id: TM, signer_person_id: "p1" });
  });

  it("records nothing for somebody who is not there, or who cannot be read", async () => {
    script("team_members", { data: [] }, { data: [] }, down, { data: [] });
    expect(await prepareAgreement(input)).toEqual({ ok: false, error: "Team member not found." });
    expect(await prepareAgreement(input)).toEqual({ ok: false, error: "Could not read the team member: db down" });
    expect(calls.some((c) => c.table === "agreements")).toBe(false);
  });
});
