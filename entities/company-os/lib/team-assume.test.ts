import { beforeEach, describe, expect, it, vi } from "vitest";
import { answerOnlySelectedColumns, builderFor, calls, fakeSupabase, resetFake, script } from "@/kernel/data/testing/fake-company-os";

// Settings → Assume: whom the list offers, and who a session may be opened as.
// Both ask who is on the team, so someone who left is in neither, and a failed
// read is an error rather than "not on the team".
vi.mock("@/kernel/data/supabase", () => fakeSupabase());
vi.mock("next/headers", () => ({ cookies: async () => ({ set: vi.fn() }) }));
vi.mock("@/kernel/identity/access-request", () => ({ requirePermission: async () => ({ user: { email: "admin@example.test" } }) }));
vi.mock("@/kernel/audit/audit", () => ({ recordAudit: vi.fn() }));
vi.mock("@/kernel/identity/portal-auth", () => ({ ASSUME_SESSION_MINUTES: 30 }));
vi.mock("@/kernel/identity/team-assume", () => ({ TEAM_ASSUME_COOKIE: "assume", TEAM_ASSUME_PATH: "/team" }));
vi.mock("@/kernel/identity/writes", () => ({
  insertPortalAssumeSessions: (row: unknown) => builderFor("portal_assume_sessions").insert(row),
  updatePortalAssumeSessions: (row: unknown) => builderFor("portal_assume_sessions").update(row),
}));

const { listAssumableTeamMembers } = await import("./team-assumable");
const { startTeamAssume } = await import("./team-assume");

const ON_TEAM = ["in", "status", ["active", "on_leave", "notice", "pre_start"]];
const down = { error: { message: "db down" } };

beforeEach(() => {
  resetFake();
  answerOnlySelectedColumns();
});

describe("listAssumableTeamMembers", () => {
  it("offers each person with a login once, contractors first, and no address or sign-in", async () => {
    script(
      "team_members",
      { data: [{ id: "m1", person_id: "p1" }, { id: "m2", person_id: "p2" }, { id: "m3", person_id: "p2" }, { id: "m4", person_id: "p3" }] },
      { data: [{ id: "m1", employment_type: "full_time" }, { id: "m2", employment_type: "contract" }, { id: "m3", employment_type: "full_time" }, { id: "m4", employment_type: "intern" }] },
    );
    const name = (id: string, full_name: string) => ({ id, full_name, email: `${id}@example.test` });
    script(
      "people",
      { data: [name("p1", "Ana"), name("p2", "Bo"), name("p3", "Cam")] },
      { data: [{ id: "p1", auth_user_id: "u1" }, { id: "p2", auth_user_id: "u2" }, { id: "p3", auth_user_id: null }] },
    );
    const list = await listAssumableTeamMembers();
    expect(list.map((m) => [m.personId, m.name, m.contractor])).toEqual([["p2", "Bo", true], ["p1", "Ana", false]]);
    expect(Object.keys(list[0]).sort()).toEqual(["contractor", "kind", "name", "personId"]);
    expect(calls[0].filters).toEqual([ON_TEAM]);
  });

  it("raises when the team cannot be read, rather than leaving someone out", async () => {
    script("team_members", down);
    await expect(listAssumableTeamMembers()).rejects.toThrow("db down");
  });
});

describe("startTeamAssume", () => {
  it("opens a session as somebody on the team", async () => {
    script("team_members", { data: [{ person_id: "p1" }] });
    script("portal_assume_sessions", { data: { id: "s1" } });
    expect(await startTeamAssume("p1")).toEqual({ ok: true });
    expect(calls[0].filters).toEqual([["in", "person_id", ["p1"]], ON_TEAM]);
  });

  it("opens none as somebody who is not, or when that cannot be read", async () => {
    script("team_members", { data: [] }, down);
    expect(await startTeamAssume("p1")).toEqual({ ok: false, error: "That person is not on the team." });
    expect(await startTeamAssume("p1")).toEqual({ ok: false, error: "db down" });
    expect(calls.some((c) => c.table === "portal_assume_sessions")).toBe(false);
  });
});
