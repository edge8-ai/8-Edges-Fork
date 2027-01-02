import { beforeEach, describe, expect, it, vi } from "vitest";
import { builderFor, calls, resetFake, script, tick, timeline } from "@/kernel/data/testing/fake-company-os";

// I2.299.5. Settling a joiner at the action seam, with the database, the auth
// admin client and the grant helper faked: what an admin pressing Confirm or
// Remove would then find in People, on the team, in the grants and among the
// logins, and whom Joined by link lists.
const auth = { deleted: [] as string[], deleteError: null as string | null, at: [] as number[] };
const rpcs: string[] = [];
vi.mock("@/kernel/data/supabase", () => ({
  companyOs: {
    from: (table: string) => builderFor(table),
    rpc: async (fn: string) => {
      rpcs.push(fn);
      return { data: null, error: null };
    },
  },
  supabase: {
    auth: {
      admin: {
        deleteUser: async (id: string) => {
          auth.at.push(tick());
          if (auth.deleteError) return { error: { message: auth.deleteError } };
          auth.deleted.push(id);
          return { error: null };
        },
      },
    },
  },
}));
const audits: { context?: Record<string, unknown> }[] = [];
vi.mock("@/kernel/audit/audit", () => ({ recordAudit: async (a: (typeof audits)[number]) => void audits.push(a) }));
vi.mock("@/kernel/identity/writes", () => ({
  updatePeople: (patch: unknown) => builderFor("people").update(patch),
  updateTeamMembers: (patch: unknown) => builderFor("team_members").update(patch),
  deleteTeamMembers: () => builderFor("team_members").delete(),
}));
vi.mock("@/kernel/identity/session", () => ({ mintVerifyLink: vi.fn() }));
vi.mock("@/kernel/identity/temporary-password-issue", () => ({ issueTemporaryPassword: vi.fn() }));
vi.mock("@/kernel/messaging/email", () => ({ canSendEmail: () => true, sendTransactionalEmail: vi.fn() }));
vi.mock("./access-invite", () => ({ listAuthUsers: async () => [], INVITE_TEAM_STATUS: "active" }));
vi.mock("./join", () => ({ JOINER_TEAM_STATUS: "pre_start" }));
const grants: { personId: string; roleId: string; reason: unknown }[] = [];
const revokes: { id: string; reason: string; at: number }[] = [];
const grantable = [
  { id: "r-rev", key: "revenue", name: "Revenue", description: "" },
  { id: "r-sa", key: "super-admin", name: "Super Admin", description: "" },
];
vi.mock("./access-grant", () => ({
  loadGrantableRoles: async () => grantable,
  grantRoleTo: async (g: { personId: string; roleId: string; reason: unknown }) => {
    grants.push(g);
    const role = grantable.find((r) => r.id === g.roleId);
    return { ok: true, message: "", roleName: role?.name ?? g.roleId, roleKey: role?.key ?? "", assignmentId: `g-${grants.length}` };
  },
  revokeGrantAs: async (_a: unknown, id: string, reason: string) => {
    revokes.push({ id, reason, at: tick() });
    return { ok: true, message: "", id };
  },
}));
const asked: string[] = [];
const guard = { refuse: false };
vi.mock("@/kernel/identity/access-request", () => ({
  requirePermission: async (atom: string) => {
    asked.push(atom);
    if (guard.refuse) throw new Error("NEXT_REDIRECT /admin/refused");
    return { roles: [], user: { id: "auth-boss", email: "boss@example.com" }, personId: "p-boss" };
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
// What Company OS tells the bus: the notifications entity closes the other
// managers' notices about a joiner on join_link.settled (deliver-asks.test.ts).
const published: { name: string; payload: unknown }[] = [];
vi.mock("@/kernel/events", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/kernel/events")>()),
  publish: async (name: string, payload: unknown) => void published.push({ name, payload }),
}));

import { confirmJoinerAction, removeJoinerAction } from "./join-settle-actions";
import { loadUnsettledJoiners } from "./join-settle";

const JOINER = "11111111-2222-4333-8444-555555555555";
const unsettled = (over: Record<string, unknown> = {}) => ({
  id: JOINER,
  person_id: "p-jo",
  team_member_id: "tm-1",
  confirmed_at: null,
  removed_at: null,
  ...over,
});
const AVERY = { id: "p-jo", auth_user_id: "u-jo", full_name: "Avery Example", display_name: null, preferred_name: null, email: "avery@example.com" };
const preStart = { id: "tm-1", status: "pre_start", employment_type: "full_time" };

/** The reads every settle starts with: the joiner row, their person's name and sign-in, their team row. */
function joinerReads(row = unsettled(), team: Record<string, unknown> | null = preStart) {
  script("join_link_joiners", { data: [row] }, { data: [{ id: JOINER }] });
  script("people", { data: [AVERY] }, { data: [AVERY] }, { data: [{ id: "p-jo" }] });
  script("team_members", { data: team ? [team] : [] }, { data: [{ id: "tm-1" }] });
}
const writesTo = (table: string) => calls.filter((c) => c.table === table && c.ops.some((op) => ["update", "delete", "insert", "upsert"].includes(op)));

beforeEach(() => {
  resetFake();
  auth.deleted = [];
  auth.deleteError = null;
  auth.at = [];
  rpcs.length = 0;
  audits.length = 0;
  grants.length = 0;
  revokes.length = 0;
  asked.length = 0;
  guard.refuse = false;
  published.length = 0;
});

describe("Confirm", () => {
  it("with no roles moves the joiner from pre_start to active and stamps who confirmed them", async () => {
    joinerReads();
    const res = await confirmJoinerAction({ joinerId: JOINER });
    expect(res).toEqual({ ok: true, message: "Avery Example is confirmed and counts as current staff." });
    const [team] = writesTo("team_members");
    expect(team.payloads).toEqual([{ status: "active" }]);
    expect(team.filters).toEqual(expect.arrayContaining([["eq", "id", "tm-1"], ["eq", "status", "pre_start"]]));
    const [stamp] = writesTo("join_link_joiners");
    expect(stamp.payloads[0]).toMatchObject({ confirmed_by: "p-boss" });
    expect(grants).toEqual([]);
    // The login is kept: Confirm takes nothing back.
    expect(auth.deleted).toEqual([]);
  });

  it("grants the picked roles through the grant path, with the reason, after the joiner is active", async () => {
    joinerReads();
    const res = await confirmJoinerAction({ joinerId: JOINER, roleKeys: ["revenue"], reason: "Runs the pipeline" });
    expect(res).toEqual({ ok: true, message: "Avery Example is confirmed and counts as current staff, holding Revenue." });
    expect(grants).toEqual([{ access: expect.anything(), personId: "p-jo", roleId: "r-rev", reason: "Runs the pipeline" }]);
    expect(writesTo("team_members")[0].payloads).toEqual([{ status: "active" }]);
    expect(audits.at(-1)?.context).toMatchObject({ action: "join_link_joiner_confirmed", grants: ["g-1"] });
  });

  it("asks why when roles are picked, before reading anything", async () => {
    const res = await confirmJoinerAction({ joinerId: JOINER, roleKeys: ["revenue"], reason: "" });
    expect(res).toEqual({ ok: false, error: "Say why they get these roles, in a few words." });
    expect(calls).toEqual([]);
  });

  it("refuses a role the confirmer may not grant, and changes nothing", async () => {
    joinerReads();
    const res = await confirmJoinerAction({ joinerId: JOINER, roleKeys: ["finance"], reason: "Pays the claims" });
    expect(res).toEqual({ ok: false, error: "You cannot grant finance here. Nothing was changed." });
    expect(writesTo("team_members")).toEqual([]);
    expect(writesTo("join_link_joiners")).toEqual([]);
    expect(grants).toEqual([]);
  });

  it("refuses Super Admin for a contractor joiner, and changes nothing", async () => {
    joinerReads(unsettled(), { ...preStart, employment_type: "contract" });
    const res = await confirmJoinerAction({ joinerId: JOINER, roleKeys: ["super-admin"], reason: "Runs the company" });
    expect(res.ok).toBe(false);
    expect(writesTo("team_members")).toEqual([]);
    expect(writesTo("join_link_joiners")).toEqual([]);
  });

  // Review item 21: Confirm used to settle them and say "counts as current
  // staff" whatever their team row said.
  it("refuses a joiner whose team row someone moved off the team, saying so, and changes nothing", async () => {
    joinerReads(unsettled(), { ...preStart, status: "terminated" });
    const res = await confirmJoinerAction({ joinerId: JOINER });
    expect(res).toEqual({
      ok: false,
      error: "Avery Example's team membership is terminated now, so confirming them would not make them current staff. Nothing was changed.",
    });
    expect(writesTo("join_link_joiners")).toEqual([]);
    expect(writesTo("team_members")).toEqual([]);
  });

  it("settles a joiner someone already made current staff from their team record, leaving that row as it is", async () => {
    joinerReads(unsettled(), { ...preStart, status: "on_leave" });
    const res = await confirmJoinerAction({ joinerId: JOINER });
    expect(res).toEqual({ ok: true, message: "Avery Example is confirmed and counts as current staff." });
    expect(writesTo("join_link_joiners")[0].payloads[0]).toMatchObject({ confirmed_by: "p-boss" });
    expect(writesTo("team_members")).toEqual([]);
  });

  it("hands the claim back when the team row moved between the read and the move, and says so", async () => {
    script("join_link_joiners", { data: [unsettled()] }, { data: [{ id: JOINER }] }, { data: null });
    script("people", { data: [AVERY] }, { data: [AVERY] });
    script("team_members", { data: [preStart] }, { data: [] }); // the move matches nothing: the row is no longer pre_start
    const res = await confirmJoinerAction({ joinerId: JOINER });
    expect(res).toEqual({ ok: false, error: "Avery Example's team membership changed a moment ago, so nothing was confirmed. Reload to see it." });
    const [, release] = writesTo("join_link_joiners");
    expect(release.payloads[0]).toEqual({ confirmed_at: null, confirmed_by: null });
  });

  it("refuses a joiner already confirmed", async () => {
    script("join_link_joiners", { data: [unsettled({ confirmed_at: "2026-12-02T09:00:00Z" })] });
    const res = await confirmJoinerAction({ joinerId: JOINER });
    expect(res).toEqual({ ok: false, error: "They are already confirmed." });
    expect(writesTo("team_members")).toEqual([]);
  });
});

describe("Remove", () => {
  it("leaves no login, People link or team row behind, keeps the person, and frees nothing on the link", async () => {
    joinerReads();
    script("access_role_assignments", { data: [{ id: "g-7" }] });
    const res = await removeJoinerAction({ joinerId: JOINER, reason: "Not one of ours" });
    expect(res).toEqual({ ok: true, message: "Avery Example is removed. Their login and team membership are gone; their People record stays." });
    // Their grants are revoked, People's link to the login comes off, and the login is deleted.
    expect(revokes).toEqual([{ id: "g-7", reason: "Not one of ours", at: expect.any(Number) }]);
    const [unlink] = writesTo("people");
    expect(unlink.payloads).toEqual([{ auth_user_id: null }]);
    expect(unlink.filters).toEqual(expect.arrayContaining([["eq", "auth_user_id", "u-jo"]]));
    expect(auth.deleted).toEqual(["u-jo"]);
    // The team row the join made is deleted, and only that one.
    const [team] = writesTo("team_members");
    expect(team.ops).toContain("delete");
    expect(team.filters).toEqual(expect.arrayContaining([["eq", "id", "tm-1"], ["eq", "status", "pre_start"]]));
    // The People record is never deleted, and the joiner row says who, when and why.
    expect(calls.some((c) => c.table === "people" && c.ops.includes("delete"))).toBe(false);
    const [stamp] = writesTo("join_link_joiners");
    expect(stamp.payloads[0]).toMatchObject({ removed_by: "p-boss", remove_reason: "Not one of ours" });
    // A removal hands no use back: the link's count stays where it was.
    expect(rpcs).toEqual([]);
  });

  it("requires a reason, before reading anything", async () => {
    const res = await removeJoinerAction({ joinerId: JOINER, reason: " " });
    expect(res).toEqual({ ok: false, error: "Say why, in a few words." });
    expect(calls).toEqual([]);
  });

  it("is refused for a confirmed joiner, and touches nothing", async () => {
    script("join_link_joiners", { data: [unsettled({ confirmed_at: "2026-12-02T09:00:00Z" })] });
    const res = await removeJoinerAction({ joinerId: JOINER, reason: "Not one of ours" });
    expect(res).toEqual({
      ok: false,
      error: "They are confirmed, so Remove no longer applies: a confirmed employee leaves through their team record.",
    });
    expect(auth.deleted).toEqual([]);
    expect(writesTo("people")).toEqual([]);
    expect(writesTo("team_members")).toEqual([]);
    expect(writesTo("join_link_joiners")).toEqual([]);
  });

  it("is refused once their team row has moved on from pre_start, and touches nothing", async () => {
    joinerReads(unsettled(), { ...preStart, status: "active" });
    const res = await removeJoinerAction({ joinerId: JOINER, reason: "Not one of ours" });
    expect(res.ok).toBe(false);
    expect(auth.deleted).toEqual([]);
    expect(writesTo("team_members")).toEqual([]);
  });
});

// Two admins settling the same joiner at once (review item 13). Each claims
// the joiner row with an update that matches only an unsettled row, and does
// nothing else until that claim lands, so whoever claims second is refused and
// touches nothing. The second admin's reads are stale on purpose: they read the
// joiner as unsettled before the first admin's claim landed.
describe("two admins settling one joiner at once", () => {
  /** The reads a settle starts with, as an admin who opened the card before anyone settled the joiner sees them. */
  function staleReads() {
    script("join_link_joiners", { data: [unsettled()] });
    script("people", { data: [AVERY] }, { data: [AVERY] });
    script("team_members", { data: [preStart] });
  }

  it("Remove claims the joiner row before it revokes, unlinks or deletes anything", async () => {
    joinerReads();
    script("access_role_assignments", { data: [{ id: "g-7" }] });
    expect(await removeJoinerAction({ joinerId: JOINER, reason: "Not one of ours" })).toMatchObject({ ok: true });
    const claim = writesTo("join_link_joiners")[0];
    // The claim is the removal's stamp, made only on a row nobody has settled.
    expect(claim.payloads[0]).toMatchObject({ removed_by: "p-boss", remove_reason: "Not one of ours" });
    expect(claim.filters).toEqual(expect.arrayContaining([["is", "confirmed_at", null], ["is", "removed_at", null]]));
    const claimAt = claim.resolvedAt!;
    expect(revokes[0].at).toBeGreaterThan(claimAt);
    expect(writesTo("people")[0].resolvedAt!).toBeGreaterThan(claimAt);
    expect(auth.at[0]).toBeGreaterThan(claimAt);
    expect(writesTo("team_members")[0].resolvedAt!).toBeGreaterThan(claimAt);
    expect(timeline().filter((t) => t.endsWith(":update") || t.endsWith(":delete"))[0]).toBe("join_link_joiners:update");
  });

  it("Confirm then Remove: the Remove claims nothing, so it is refused and the confirmed joiner keeps their login and team row", async () => {
    staleReads();
    script("join_link_joiners", { data: [{ id: JOINER }] }); // Confirm's claim
    script("team_members", { data: [{ id: "tm-1" }] }); // pre_start to active
    expect(await confirmJoinerAction({ joinerId: JOINER })).toMatchObject({ ok: true });

    staleReads();
    script("join_link_joiners", { data: [] }); // Remove's claim: the row is confirmed by now
    const res = await removeJoinerAction({ joinerId: JOINER, reason: "Not one of ours" });

    expect(res).toEqual({ ok: false, error: "Someone settled them a moment ago. Reload to see how." });
    expect(revokes).toEqual([]);
    expect(auth.deleted).toEqual([]);
    expect(writesTo("people")).toEqual([]);
    expect(writesTo("team_members").map((c) => c.ops[0])).toEqual(["update"]);
    expect(calls.some((c) => c.table === "access_role_assignments")).toBe(false);
  });

  it("Remove then Confirm: the Confirm claims nothing, so it is refused and neither moves the team row nor grants", async () => {
    staleReads();
    script("join_link_joiners", { data: [{ id: JOINER }] }); // Remove's claim
    script("access_role_assignments", { data: [] });
    script("people", { data: [{ id: "p-jo" }] }); // unlink the login
    script("team_members", { data: [{ id: "tm-1" }] }); // delete the team row
    expect(await removeJoinerAction({ joinerId: JOINER, reason: "Not one of ours" })).toMatchObject({ ok: true });

    staleReads();
    script("join_link_joiners", { data: [] }); // Confirm's claim: the row is removed by now
    const res = await confirmJoinerAction({ joinerId: JOINER, roleKeys: ["revenue"], reason: "Runs the pipeline" });

    expect(res).toEqual({ ok: false, error: "Someone settled them a moment ago. Reload to see how." });
    expect(grants).toEqual([]);
    expect(writesTo("team_members").map((c) => c.ops[0])).toEqual(["delete"]);
  });

  it("a Remove that fails after its claim hands the claim back, so they stay under Joined by link to remove again", async () => {
    joinerReads();
    script("access_role_assignments", { data: [] });
    script("people", { data: null }); // put People's link back after the failed delete
    script("join_link_joiners", { data: null }); // hand the claim back
    auth.deleteError = "auth is down";
    const res = await removeJoinerAction({ joinerId: JOINER, reason: "Not one of ours" });
    expect(res.ok).toBe(false);
    const [claim, release] = writesTo("join_link_joiners");
    expect(claim.payloads[0]).toMatchObject({ removed_by: "p-boss" });
    expect(release.payloads[0]).toEqual({ removed_at: null, removed_by: null, remove_reason: null });
    expect(release.filters).toEqual(expect.arrayContaining([["eq", "id", JOINER]]));
    // Nothing past the failed step ran: the team row stays, and no removal is audited.
    expect(writesTo("team_members")).toEqual([]);
    expect(audits).toEqual([]);
  });
});

// Review item 20: every holder of access.manage got a notice when the joiner
// joined; once one of them settles the joiner, the others' notices close.
describe("closing the other managers' notices", () => {
  it("is asked for once a Confirm lands, keyed on the joiner's team row as the notice is", async () => {
    joinerReads();
    await confirmJoinerAction({ joinerId: JOINER });
    expect(published).toEqual([{ name: "join_link.settled", payload: { teamMemberId: "tm-1" } }]);
  });

  it("is asked for once a Remove lands, with the id of the team row it deleted", async () => {
    joinerReads();
    script("access_role_assignments", { data: [] });
    await removeJoinerAction({ joinerId: JOINER, reason: "Not one of ours" });
    expect(published).toEqual([{ name: "join_link.settled", payload: { teamMemberId: "tm-1" } }]);
  });

  it("is not asked for by a settle that is refused", async () => {
    script("join_link_joiners", { data: [unsettled({ confirmed_at: "2026-12-02T09:00:00Z" })] });
    await removeJoinerAction({ joinerId: JOINER, reason: "Not one of ours" });
    joinerReads(unsettled(), { ...preStart, status: "terminated" });
    await confirmJoinerAction({ joinerId: JOINER });
    expect(published).toEqual([]);
  });
});

describe("the guard", () => {
  it.each([
    ["Confirm", () => confirmJoinerAction({ joinerId: JOINER })],
    ["Remove", () => removeJoinerAction({ joinerId: JOINER, reason: "Not one of ours" })],
  ])("%s asks for access.manage before anything else", async (_name, act) => {
    guard.refuse = true;
    await expect(act()).rejects.toThrow("NEXT_REDIRECT");
    expect(asked).toEqual(["access.manage"]);
    expect(calls).toEqual([]);
  });
});

describe("the joiners Joined by link lists", () => {
  it("are only the unsettled, newest first, with who they are, the link and its type", async () => {
    script("join_link_joiners", {
      data: [
        { id: "j-1", link_id: "l-1", person_id: "p-jo", joined_at: "2026-12-02T09:00:00Z" },
        { id: "j-2", link_id: "l-1", person_id: "p-sam", joined_at: "2026-12-01T09:00:00Z" },
      ],
    });
    script("join_links", { data: [{ id: "l-1", label: "December intake", employment_type: "full_time" }] });
    script("people", {
      data: [
        AVERY,
        { id: "p-sam", full_name: "Sam Example", display_name: null, preferred_name: null, email: "sam@example.com" },
      ],
    });
    const joiners = await loadUnsettledJoiners();
    expect(joiners.map((j) => [j.name, j.email, j.linkLabel, j.employmentType])).toEqual([
      ["Avery Example", "avery@example.com", "December intake", "full_time"],
      ["Sam Example", "sam@example.com", "December intake", "full_time"],
    ]);
    const read = calls.find((c) => c.table === "join_link_joiners")!;
    expect(read.filters).toEqual(expect.arrayContaining([["is", "confirmed_at", null], ["is", "removed_at", null]]));
  });

  // Decided in review (2026-12-03): a joiner whose team row was ended from the
  // team record (terminated, alumni) is settled by that record, so Joined by
  // link neither lists nor counts them. The tab's count is this list's length
  // plus the pending invitations (invitations-tab.test.ts).
  it("skip a joiner whose team row has ended, and keep one still in pre_start", async () => {
    script("join_link_joiners", {
      data: [
        { id: "j-1", link_id: "l-1", person_id: "p-jo", team_member_id: "tm-1", joined_at: "2026-12-02T09:00:00Z" },
        { id: "j-2", link_id: "l-1", person_id: "p-sam", team_member_id: "tm-2", joined_at: "2026-12-01T09:00:00Z" },
        { id: "j-3", link_id: "l-1", person_id: "p-kai", team_member_id: "tm-3", joined_at: "2026-11-30T09:00:00Z" },
      ],
    });
    script("team_members", {
      data: [
        { id: "tm-1", status: "pre_start" },
        { id: "tm-2", status: "terminated" },
        { id: "tm-3", status: "alumni" },
      ],
    });
    script("join_links", { data: [{ id: "l-1", label: "December intake", employment_type: "full_time" }] });
    script("people", { data: [AVERY] });
    const joiners = await loadUnsettledJoiners();
    expect(joiners.map((j) => [j.id, j.name])).toEqual([["j-1", "Avery Example"]]);
  });

  // Review item 17: a missing link used to read as Full-time.
  it("say nothing about the type of a joiner whose link could not be found, rather than guessing Full-time", async () => {
    script("join_link_joiners", { data: [{ id: "j-1", link_id: "l-gone", person_id: "p-jo", joined_at: "2026-12-02T09:00:00Z" }] });
    script("join_links", { data: [] });
    script("people", { data: [AVERY] });
    const [joiner] = await loadUnsettledJoiners();
    expect(joiner.employmentType).toBeNull();
    expect(joiner.name).toBe("Avery Example");
  });

  // Review item 16: PostgREST answers at most a thousand rows a request, so a
  // single read cut the list, and the tab's count with it, at a thousand.
  it("go past a thousand, read page by page", async () => {
    const row = (i: number) => ({ id: `j-${i}`, link_id: "l-1", person_id: "p-jo", joined_at: "2026-12-02T09:00:00Z" });
    script("join_link_joiners", { data: Array.from({ length: 1000 }, (_, i) => row(i)) }, { data: [row(1000)] });
    script("join_links", { data: [{ id: "l-1", label: "December intake", employment_type: "full_time" }] });
    script("people", { data: [AVERY] });
    expect(await loadUnsettledJoiners()).toHaveLength(1001);
    const pages = calls.filter((c) => c.table === "join_link_joiners");
    expect(pages).toHaveLength(2);
    expect(pages.every((c) => c.ops.includes("range"))).toBe(true);
  });
});
