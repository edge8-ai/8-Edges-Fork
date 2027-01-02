import { beforeEach, describe, expect, it, vi } from "vitest";
import { answerOnlySelectedColumns, builderFor, calls, resetFake, script } from "@/kernel/data/testing/fake-company-os";

// The client admin's Users page shows each person's email in its own column,
// so the name never repeats it: a person with no name stored is "Unnamed"
// (S.16.26).

vi.mock("@/kernel/data/supabase", () => ({ companyOs: { from: (table: string) => builderFor(table) }, companyOsUntyped: { from: (table: string) => builderFor(table) } }));
vi.mock("@/entities/contacts", () => ({ personCompanyLinkIds: vi.fn(), linkPersonToCompany: vi.fn() }));
vi.mock("@/entities/crm", () => ({
  invitePortalMemberCore: vi.fn(),
  resendPortalLinkCore: vi.fn(),
  revokePortalMemberCore: vi.fn(),
  portalStatusesFor: async () => () => "active",
}));
vi.mock("@/kernel/audit/audit", () => ({ recordAudit: vi.fn() }));
vi.mock("@/kernel/identity/writes", () => ({ insertPeople: vi.fn(), updatePortalMembers: vi.fn() }));

import type { PortalActor } from "@/kernel/identity/portal-auth";
import { linkPersonToCompany, personCompanyLinkIds } from "@/entities/contacts";
import { invitePortalMemberCore, resendPortalLinkCore, revokePortalMemberCore } from "@/entities/crm";
import { insertPeople } from "@/kernel/identity/writes";
import { inviteCompanyUser, listCompanyUsers, resendCompanyUserInvite, revokeCompanyUser } from "./users";

const actor = { personId: "p-admin", email: "admin@client.test", companyScope: ["co-1"], memberships: [{ companyId: "co-1", companyName: "Acme", role: "admin" }], impersonation: null } as unknown as PortalActor;
const member = (people: Record<string, string | null>) => ({ person_id: people.id, role: "viewer", status: "active", people: { auth_user_id: null, ...people } });

beforeEach(() => {
  resetFake();
  answerOnlySelectedColumns();
  vi.clearAllMocks();
});

describe("the client's Users page", () => {
  it("names each person without repeating their email", async () => {
    script("portal_members", {
      data: [
        member({ id: "p1", display_name: "Lan Trần", full_name: "Trần Thị Lan", preferred_name: null, email: "lan@client.test" }),
        member({ id: "p2", display_name: null, full_name: null, preferred_name: null, email: "anon@client.test" }),
      ],
    });
    const users = await listCompanyUsers(actor, "co-1");
    expect(users?.map((u) => [u.name, u.email])).toEqual([
      ["Lan Trần", "lan@client.test"],
      ["Unnamed", "anon@client.test"],
    ]);
  });

  it("raises when the read fails, rather than saying the company has no users", async () => {
    script("portal_members", { error: { message: "connection reset" } });
    await expect(listCompanyUsers(actor, "co-1")).rejects.toThrow("company users");
  });
});

describe("inviting a company user", () => {
  const invite = { companyId: "co-1", name: "Lan Trần", email: "Lan@Client.test", role: "viewer" };
  const row = (over: Record<string, string | null> = {}) => ({ id: "p1", email: "lan@client.test", archived_at: null, ...over });
  // The person is found by address, then their record says whether it is archived.
  const onFile = (over: Record<string, string | null> = {}) => script("people", { data: [row(over)] }, { data: [row(over)] });

  it("refuses when the lookup fails, and creates nobody", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    script("people", { error: { message: "connection reset" } });
    expect(await inviteCompanyUser(actor, invite)).toEqual({ ok: false, error: "Could not look up this email. Try again." });
    expect(insertPeople).not.toHaveBeenCalled();
    expect(invitePortalMemberCore).not.toHaveBeenCalled();
  });

  it("refuses when the record of the person found cannot be read, and invites nobody", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    script("people", { data: [row()] }, { error: { message: "connection reset" } });
    expect(await inviteCompanyUser(actor, invite)).toEqual({ ok: false, error: "Could not look up this email. Try again." });
    expect(insertPeople).not.toHaveBeenCalled();
    expect(invitePortalMemberCore).not.toHaveBeenCalled();
  });

  it("reads whether the person is archived, and nothing else about them", async () => {
    onFile({ archived_at: "2026-01-01" });
    await inviteCompanyUser(actor, invite);
    expect(calls.map((c) => c.columns)).toEqual(["id", "id, archived_at"]);
  });

  it("refuses when the company link cannot be checked, and links nobody", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    onFile();
    vi.mocked(personCompanyLinkIds).mockResolvedValue({ data: null, error: { message: "connection reset" } } as never);
    expect(await inviteCompanyUser(actor, invite)).toEqual({ ok: false, error: "Could not check the contact's link to your company. Try again." });
    expect(linkPersonToCompany).not.toHaveBeenCalled();
    expect(invitePortalMemberCore).not.toHaveBeenCalled();
  });

  it("invites the person already on file", async () => {
    onFile();
    vi.mocked(personCompanyLinkIds).mockResolvedValue({ data: [{ id: "link-1" }], error: null } as never);
    vi.mocked(invitePortalMemberCore).mockResolvedValue({ ok: true, message: "Invited." });
    expect(await inviteCompanyUser(actor, invite)).toEqual({ ok: true, message: "Invited." });
    expect(insertPeople).not.toHaveBeenCalled();
    expect(vi.mocked(invitePortalMemberCore).mock.calls[0].slice(0, 2)).toEqual(["p1", "co-1"]);
  });

  // people.email ignores capitals and is unique, so creating a contact whose
  // stored address differs only in capitals is refused by the database.
  it("invites the person on file whatever the capitals in their stored address", async () => {
    onFile({ email: "LAN@client.test" });
    vi.mocked(personCompanyLinkIds).mockResolvedValue({ data: [{ id: "link-1" }], error: null } as never);
    vi.mocked(invitePortalMemberCore).mockResolvedValue({ ok: true, message: "Invited." });
    expect(await inviteCompanyUser(actor, invite)).toEqual({ ok: true, message: "Invited." });
    expect(insertPeople).not.toHaveBeenCalled();
    expect(vi.mocked(invitePortalMemberCore).mock.calls[0].slice(0, 2)).toEqual(["p1", "co-1"]);
  });

  it("refuses an address that belongs to an archived contact", async () => {
    onFile({ archived_at: "2026-01-01" });
    expect(await inviteCompanyUser(actor, invite)).toMatchObject({ ok: false, error: expect.stringContaining("archived contact") });
    expect(invitePortalMemberCore).not.toHaveBeenCalled();
  });
});

describe("managing a company user", () => {
  it("says the check failed, not that they are no member, and does nothing", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const failed = { ok: false, error: "Could not check your company's users. Try again." };
    script("portal_members", { error: { message: "connection reset" } }, { error: { message: "connection reset" } });
    expect(await resendCompanyUserInvite(actor, { companyId: "co-1", personId: "p1" })).toEqual(failed);
    expect(await revokeCompanyUser(actor, { companyId: "co-1", personId: "p1" })).toEqual(failed);
    expect(resendPortalLinkCore).not.toHaveBeenCalled();
    expect(revokePortalMemberCore).not.toHaveBeenCalled();
  });

  it("asks nothing about a company the actor does not administer", async () => {
    expect(await listCompanyUsers(actor, "co-2")).toBeNull();
    expect(await revokeCompanyUser(actor, { companyId: "co-2", personId: "p1" })).toMatchObject({ ok: false });
    expect(calls).toHaveLength(0);
  });
});
