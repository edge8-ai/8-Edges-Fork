import { beforeEach, describe, expect, it, vi } from "vitest";
import { calls, fakeSupabase, resetFake, script } from "@/kernel/data/testing/fake-company-os";

// W.144: an admin signed in through the admin login was named by their email
// on every comment, "Resolved by" and audit row, with no person id at all.

vi.mock("@/kernel/data/supabase", () => fakeSupabase());
vi.mock("@/entities/contacts", () => ({ activePlacementAt: vi.fn(), activeClientIdsOf: vi.fn() }));
let held: string[] = [];
let impersonation: { adminEmail: string; sessionId: string; expiresAt: string } | null = null;
let actionHeader: string | null = null;
vi.mock("@/kernel/identity/access-request", () => ({
  getAccess: async () => ({ user: { id: "u1", email: "ada@example.com" }, may: (p: string) => held.includes(p), impersonation }),
}));
vi.mock("@/kernel/identity/team-auth", () => ({ getTeamActor: async () => ({ actor: null }) }));
// The real refuseWritesWhileAssuming runs, so taking its call out of
// boardActorFor turns the assume tests red. Only the request headers are faked.
vi.mock("next/headers", () => ({
  headers: async () => new Headers(actionHeader ? { "next-action": actionHeader } : {}),
  cookies: async () => ({ get: () => undefined }),
}));
vi.mock("@/kernel/identity/admin-register", () => ({ holdsSuperAdminGrant: async () => true }));

const { adminBoardActor, boardActorFor } = await import("./access");

beforeEach(() => {
  resetFake();
  held = [];
  impersonation = null;
  actionHeader = null;
});

describe("adminBoardActor", () => {
  it("names the admin by the name the board shows, and carries their person id", async () => {
    script("people", { data: [{ id: "p1" }] }, { data: [{ id: "p1", display_name: "Ada Rivers", preferred_name: null, full_name: "Ada Maria Rivers", email: "ada@example.com" }] });
    expect(await adminBoardActor("Ada@Example.com")).toEqual({ label: "Ada Rivers", personId: "p1", isAdmin: true });
  });

  it("keeps the email and no id when nobody has that email", async () => {
    script("people", { data: [] });
    expect(await adminBoardActor("admin@example.com")).toEqual({ label: "admin@example.com", personId: null, isAdmin: true });
  });

  it("keeps the email when the read fails, so a write never fails over a name", async () => {
    script("people", { error: { message: "people unavailable" } });
    expect(await adminBoardActor("admin@example.com")).toEqual({ label: "admin@example.com", personId: null, isAdmin: true });
  });

  it("keeps the email and no id when the name cannot be read", async () => {
    script("people", { data: [{ id: "p1" }] }, { error: { message: "people unavailable" } });
    expect(await adminBoardActor("admin@example.com")).toEqual({ label: "admin@example.com", personId: null, isAdmin: true });
  });

  it("matches the address literally: an underscore is not a wildcard", async () => {
    script("people", { data: [] });
    await adminBoardActor("first_last@example.com");
    const read = calls.find((c) => c.table === "people");
    expect(read?.filters).toContainEqual(["ilike", "email", "first\\_last@example.com"]);
  });

  it("names the oldest row when the address is on file twice, the same one on every read (A.56)", async () => {
    script(
      "people",
      { data: [{ id: "p-old" }, { id: "p-new" }] },
      { data: [{ id: "p-old", display_name: "Ada Rivers", preferred_name: null, full_name: null, email: "ada@example.com" }] },
    );
    expect(await adminBoardActor("ada@example.com")).toEqual({ label: "Ada Rivers", personId: "p-old", isAdmin: true });
    // The order is asked of the database; no `.limit(1)` cuts the answer to an arbitrary row.
    const read = calls.find((c) => c.table === "people");
    expect(read?.ops.filter((op) => op === "order")).toHaveLength(2);
    expect(read?.ops).not.toContain("limit");
  });
});

// AE.3: the Workboard's admin scope is boards.admin, not entering the Admin view.
describe("boardActorFor", () => {
  it("acts as the board's admin for whoever holds boards.admin", async () => {
    held = ["surface.admin", "boards.open", "boards.admin"];
    script("people", { data: [{ id: "p1" }] }, { data: [{ id: "p1", display_name: "Ada Rivers", preferred_name: null, full_name: null, email: "ada@example.com" }] });
    expect(await boardActorFor("b1")).toEqual({ label: "Ada Rivers", personId: "p1", isAdmin: true });
  });

  it("gives an Accountant (surface.admin and boards.open, no boards.admin) no admin scope", async () => {
    held = ["surface.admin", "boards.open"];
    expect(await boardActorFor("b1")).toBeNull();
  });

  // PR #2058 promised a read-only Team assume, but the board actions guard
  // with boardActorFor, which never refused: a Super Admin viewing as someone
  // could create, move and comment on cards in that person's name.
  it("refuses a board write while a Super Admin is viewing as someone else", async () => {
    held = ["boards.admin"];
    impersonation = { adminEmail: "alex@example.com", sessionId: "s-1", expiresAt: "2999-01-01T00:00:00Z" };
    actionHeader = "abc123";
    await expect(boardActorFor("b1")).rejects.toThrow(/read-only/);
  });

  it("still resolves the actor for a page read while viewing as someone else", async () => {
    held = ["boards.admin"];
    impersonation = { adminEmail: "alex@example.com", sessionId: "s-1", expiresAt: "2999-01-01T00:00:00Z" };
    script("people", { data: [{ id: "p1" }] }, { data: [{ id: "p1", display_name: "Ada Rivers", preferred_name: null, full_name: null, email: "ada@example.com" }] });
    expect(await boardActorFor("b1")).toEqual({ label: "Ada Rivers", personId: "p1", isAdmin: true });
  });
});
