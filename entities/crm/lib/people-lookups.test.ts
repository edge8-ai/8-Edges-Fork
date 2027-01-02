import { beforeEach, describe, expect, it, vi } from "vitest";
import { answerOnlySelectedColumns, builderFor, calls, resetFake, script } from "@/kernel/data/testing/fake-company-os";

// CRM code that finds a person by address and then reads what it needs about
// them in a second named read (I2.335.2). Each case holds what the one-query
// version did: who counts, whose row wins, and that a failed read never passes
// for "nobody".
const auth = vi.hoisted(() => ({ getUserById: vi.fn(async (id: string) => ({ data: { user: { id } }, error: null })) }));
vi.mock("@/kernel/data/supabase", () => ({
  companyOs: { from: (table: string) => builderFor(table) },
  supabase: { auth: { admin: auth } },
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/kernel/shell/surface", () => ({ revalidateSurfaces: vi.fn() }));
vi.mock("@/kernel/config/site-origin", () => ({ getSiteOrigin: async () => "https://app.example.test" }));
vi.mock("@/kernel/audit/audit", () => ({ recordAudit: vi.fn(async () => {}) }));
vi.mock("@/kernel/identity/access-request", () => ({ requirePermission: async () => ({ user: { email: "admin@example.test" } }) }));
vi.mock("@/kernel/identity/access-of-person", () => ({ holdsSurfaceAdmin: async () => false }));
vi.mock("@/kernel/identity/auth-users", () => ({ findAuthUserByEmail: async () => null, bannedUntil: () => null }));
const mint = vi.hoisted(() => vi.fn(async () => ({ verifyUrl: "https://app.example.test/portal/verify" })));
vi.mock("@/kernel/identity/session", () => ({ mintVerifyLink: mint }));
const send = vi.hoisted(() => vi.fn(async () => true));
vi.mock("@/kernel/messaging/email", () => ({ sendTransactionalEmail: send }));
vi.mock("@/entities/crm/lib/portal-emails", () => ({ portalLinkEmail: async () => ({ html: "", logBody: "" }) }));
vi.mock("@/kernel/identity/writes", () => ({
  updatePeople: (row: unknown) => builderFor("people").update(row),
  insertPortalMembers: vi.fn(),
  updatePortalMembers: vi.fn(),
}));
vi.mock("@/entities/contacts", () => ({
  companyIdsOfPerson: async () => ({ data: [], error: null }),
  personCompanyLinkIds: vi.fn(),
  contactLinksOfCompany: vi.fn(),
}));

const { guestFacts } = await import("./calendar-meetings");
const { personByEmail } = await import("./meeting-actions/sources");
const { sendSelfServeSignInLink } = await import("./portal-invite");
const { setContactEmailAndInvite } = await import("./portal-member-actions");

const down = { error: { message: "db down" } };
const peopleReads = () => calls.filter((c) => c.table === "people" && c.ops[0] === "select");

beforeEach(() => {
  resetFake();
  answerOnlySelectedColumns();
  vi.clearAllMocks();
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

describe("the guests on a calendar event", () => {
  it("are typed by their persona and team flag, and an archived contact is nobody", async () => {
    script("people",
      { data: [{ id: "p1", email: "Ana@example.test" }, { id: "p2", email: "ben@example.test" }] },
      { data: [{ id: "p1", persona: "prospect" }, { id: "p2", persona: null }] },
      { data: [{ id: "p1", is_team_member: false }, { id: "p2", is_team_member: true }] },
    );
    script("lead", { data: [] });
    script("deals", { data: [] });
    const facts = await guestFacts(["ana@example.test", "ben@example.test"]);
    expect(facts.map((f) => [f.personId, f.prospect, f.client, f.isTeam])).toEqual([
      ["p1", true, false, false],
      ["p2", false, false, true],
    ]);
    expect(peopleReads()[0].filters).toContainEqual(["is", "archived_at", null]);
  });

  it("cannot be typed on a failed read, so it raises", async () => {
    script("people", { data: [{ id: "p1", email: "ana@example.test" }] }, { data: [{ id: "p1", persona: "client" }] }, down);
    await expect(guestFacts(["ana@example.test"])).rejects.toThrow("db down");
  });
});

describe("the person who made a meeting, by address", () => {
  it("is the oldest match, archived or not, with their name", async () => {
    script("people", { data: [{ id: "old" }, { id: "new" }] }, { data: [{ id: "old", display_name: "Ana Le", preferred_name: null, full_name: null, email: "ana@example.test" }] });
    expect(await personByEmail("ana@example.test")).toEqual({ id: "old", name: "Ana Le", email: "ana@example.test" });
    expect(peopleReads()[0].filters).not.toContainEqual(["is", "archived_at", null]);
    expect(peopleReads()[1].filters).toEqual([["in", "id", ["old"]]]);
  });

  it("is nobody only when nobody has the address", async () => {
    script("people", { data: [] });
    expect(await personByEmail("ana@example.test")).toBeNull();
    script("people", { data: [{ id: "old" }] }, down);
    await expect(personByEmail("ana@example.test")).rejects.toThrow("db down");
  });
});

describe("a sign-in link a client asks for", () => {
  it("goes out for the oldest contact with a sign-in, whatever order the sign-ins come back in", async () => {
    script("people", { data: [{ id: "p2" }, { id: "p1" }] }, { data: [{ id: "p1", auth_user_id: "auth-newer" }, { id: "p2", auth_user_id: "auth-older" }] });
    script("portal_members", { data: [{ id: "m1" }] });
    await sendSelfServeSignInLink("first@client.test");
    expect(auth.getUserById).toHaveBeenCalledWith("auth-older");
    expect(send).toHaveBeenCalledTimes(1);
    expect(peopleReads()[0].filters).toContainEqual(["is", "archived_at", null]);
  });

  it("does not go out when the sign-in cannot be read", async () => {
    script("people", { data: [{ id: "p1" }] }, down);
    script("portal_members", { data: [{ id: "m1" }] });
    await sendSelfServeSignInLink("second@client.test");
    expect(mint).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });
});

describe("giving a contact an address someone else has", () => {
  it("is refused by the holder's name, archived or not, and never by their address", async () => {
    script("people", { data: [{ id: "holder" }] }, { data: [{ id: "holder", display_name: null, preferred_name: null, full_name: null, email: "taken@example.test" }] });
    expect(await setContactEmailAndInvite("p1", "c1", "taken@example.test")).toEqual({ ok: false, error: "Another contact already has taken@example.test." });
    expect(peopleReads()[0].filters).not.toContainEqual(["is", "archived_at", null]);
  });

  it("writes nothing when the lookup, or the holder's name, cannot be read", async () => {
    script("people", down);
    expect(await setContactEmailAndInvite("p1", "c1", "taken@example.test")).toEqual({ ok: false, error: "db down" });
    script("people", { data: [{ id: "holder" }] }, down);
    expect(await setContactEmailAndInvite("p1", "c1", "taken@example.test")).toEqual({ ok: false, error: "db down" });
    expect(calls.some((c) => c.ops.includes("update"))).toBe(false);
  });
});
