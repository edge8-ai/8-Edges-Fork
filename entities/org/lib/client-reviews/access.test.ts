import { beforeEach, describe, expect, it, vi } from "vitest";
import { calls, fakeSupabase, resetFake, script } from "@/kernel/data/testing/fake-company-os";

// CR.2.2: who may fill a part of a client review. The module reads the rows
// and asks the rules module; these tests drive it over the house fake and pin
// the answers a link page and the submit endpoint act on.
vi.mock("@/kernel/data/supabase", () => fakeSupabase());

import { clientPartAccess, teamMemberIdsOf, tokenMatches } from "./access";

const CYCLE = "77777777-7777-4777-8777-777777777777";
const ANA = "55555555-5555-4555-8555-555555555555";
const TOKEN = "a-long-random-link-token";

const part = (kind: string, over: Record<string, unknown> = {}) => ({
  id: `${kind}-part`,
  team_member_id: ANA,
  rater_kind: kind,
  review_type: "client",
  status: "open",
  submitted_at: null,
  ratings: {},
  achievements: null,
  improvements: null,
  comments: null,
  metadata: {},
  access_token: kind === "client_manager" ? TOKEN : null,
  ...over,
});

type Setup = {
  closedAt?: string | null;
  member?: Record<string, unknown>;
  self?: Record<string, unknown>;
  clientManager?: Record<string, unknown>;
  skipManager?: Record<string, unknown>;
  cycle?: Record<string, unknown>;
};

/** Scripts the four reads one access check makes, in the order it makes them. */
function setup({ closedAt = null, member = {}, self = {}, clientManager = {}, skipManager = {}, cycle = {} }: Setup = {}) {
  script(
    "performance_reviews",
    { data: [{ cycle_label: `client:${CYCLE}`, team_member_id: ANA }] },
    { data: [part("self", self), part("client_manager", clientManager), part("skip_manager", skipManager)] },
  );
  script("review_cycles", { data: [{ id: CYCLE, name: "November 2026", closed_at: closedAt, framework_id: "fw", skip_manager_person_id: "tim", skip_manager_link_cancelled_at: null, ...cycle }] });
  script("review_cycle_members", { data: [{ withdrawn_at: null, rater_unlocked_at: null, skip_waived_at: null, released_at: null, ...member }] });
}

const asClientManager = (token: string | null, stored: string | null = TOKEN) =>
  clientPartAccess({ id: "client_manager-part", rater_kind: "client_manager", team_member_id: ANA, access_token: stored }, { token, teamMemberId: null });

beforeEach(() => resetFake());

describe("the client manager's link", () => {
  it("may fill once the member has sent their part", async () => {
    setup({ self: { status: "submitted" } });
    expect((await asClientManager(TOKEN)).ok).toBe(true);
  });

  it("waits, saying so, while the member has not sent their part", async () => {
    setup();
    expect(await asClientManager(TOKEN)).toMatchObject({ ok: false, reason: "not_yet" });
  });

  it("may fill before the member has sent theirs once the owner unlocked it", async () => {
    setup({ member: { rater_unlocked_at: "2026-11-20T00:00:00Z" } });
    expect((await asClientManager(TOKEN)).ok).toBe(true);
  });

  // T1.111: what they sent stays theirs to update until the skip-manager marks it Reviewed.
  it("may update what it sent while the skip-manager has not marked the member", async () => {
    setup({ self: { status: "submitted" }, clientManager: { status: "submitted" } });
    expect((await asClientManager(TOKEN)).ok).toBe(true);
  });

  it("shows its own answers, read-only, once the skip-manager has marked the member", async () => {
    setup({ self: { status: "submitted" }, clientManager: { status: "submitted" }, skipManager: { status: "submitted" } });
    expect(await asClientManager(TOKEN)).toMatchObject({ ok: false, reason: "already_submitted" });
  });

  it("shows its own answers, read-only, in a cycle with no skip-manager to mark them", async () => {
    setup({ self: { status: "submitted" }, clientManager: { status: "submitted" }, cycle: { skip_manager_person_id: null } });
    expect(await asClientManager(TOKEN)).toMatchObject({ ok: false, reason: "already_submitted" });
  });

  it("opens nothing it sent to a wrong token, inside the window or not", async () => {
    setup({ self: { status: "submitted" }, clientManager: { status: "submitted" } });
    expect(await asClientManager("a-guess")).toMatchObject({ ok: false, reason: "no_match" });
  });

  it("says the cycle has closed", async () => {
    setup({ closedAt: "2026-12-05T00:00:00Z", self: { status: "submitted" } });
    expect(await asClientManager(TOKEN)).toMatchObject({ ok: false, reason: "cycle_closed" });
  });

  it("stops working once the link was cancelled", async () => {
    setup({ self: { status: "submitted" }, clientManager: { metadata: { link_cancelled_at: "2026-11-19T00:00:00Z" } } });
    expect(await asClientManager(TOKEN)).toMatchObject({ ok: false, reason: "cancelled" });
  });

  it("learns nothing from a wrong token, not even that the cycle closed", async () => {
    setup({ closedAt: "2026-12-05T00:00:00Z" });
    expect(await asClientManager("a-guess")).toMatchObject({ ok: false, reason: "no_match" });
  });

  it("never counts a missing token against a missing stored token as a match", async () => {
    setup({ self: { status: "submitted" } });
    expect(await asClientManager(null, null)).toMatchObject({ ok: false, reason: "no_match" });
  });
});

describe("the member's own part", () => {
  const asMember = (teamMemberId: string | null) =>
    clientPartAccess({ id: "self-part", rater_kind: "self", team_member_id: ANA, access_token: null }, { token: null, teamMemberId });

  it("is filled by the member while the cycle is open", async () => {
    setup();
    expect((await asMember(ANA)).ok).toBe(true);
  });

  it("is refused to anyone else, token or not", async () => {
    setup();
    expect(await asMember("someone-else")).toMatchObject({ ok: false, reason: "not_rater" });
  });

  // CR.6: the member may update what they sent until the due day ends in
  // the client's clock, or their client manager sends, whichever is first.
  it("may be updated after it is sent, while the client manager has not sent theirs", async () => {
    setup({ self: { status: "submitted" } });
    expect((await asMember(ANA)).ok).toBe(true);
    setup({ self: { status: "submitted" }, cycle: { due_date: "2099-12-04", companies: { time_zone: "America/New_York" } } });
    expect((await asMember(ANA)).ok).toBe(true);
  });

  it("reads as submitted once the client manager has sent theirs", async () => {
    setup({ self: { status: "submitted" }, clientManager: { status: "submitted" } });
    expect(await asMember(ANA)).toMatchObject({ ok: false, reason: "already_submitted" });
  });

  it("reads as submitted once the due day has passed", async () => {
    setup({ self: { status: "submitted" }, cycle: { due_date: "2000-01-03" } });
    expect(await asMember(ANA)).toMatchObject({ ok: false, reason: "already_submitted" });
  });

  it("is never updated by anyone but the member, inside the window or not", async () => {
    setup({ self: { status: "submitted" } });
    expect(await asMember("someone-else")).toMatchObject({ ok: false, reason: "not_rater" });
  });

  it("is locked, not submitted, once the cycle closed before the member sent it", async () => {
    setup({ closedAt: "2026-12-05T00:00:00Z" });
    expect(await asMember(ANA)).toMatchObject({ ok: false, reason: "locked" });
  });
});

describe("what grants nothing", () => {
  it("does not let the skip-manager fill a form here", async () => {
    setup({ self: { status: "submitted" } });
    const access = await clientPartAccess({ id: "skip_manager-part", rater_kind: "skip_manager", team_member_id: ANA, access_token: null }, { token: TOKEN, teamMemberId: null });
    expect(access).toMatchObject({ ok: false, reason: "not_rater" });
  });

  it("judges nothing when the part's label names a cycle its column does not", async () => {
    script(
      "performance_reviews",
      { data: [{ cycle_label: `client:${CYCLE}`, team_member_id: ANA }] },
      // The cycle's parts, read by the cycle column, do not include this part.
      { data: [part("self", { status: "submitted" })] },
    );
    script("review_cycles", { data: [{ id: CYCLE, name: "November 2026", closed_at: null, framework_id: "fw", skip_manager_person_id: null, skip_manager_link_cancelled_at: null }] });
    script("review_cycle_members", { data: [{ withdrawn_at: null, rater_unlocked_at: null, skip_waived_at: null, released_at: null }] });
    expect(await asClientManager(TOKEN)).toEqual({ ok: false, reason: "not_rater", setting: null });
  });

  it("refuses an id that is not a client review part", async () => {
    script("performance_reviews", { data: [] });
    expect(await asClientManager(TOKEN)).toEqual({ ok: false, reason: "not_rater", setting: null });
  });

  it("raises a failed read instead of answering that the link stopped working", async () => {
    script("performance_reviews", { data: null, error: { message: "boom" } });
    await expect(asClientManager(TOKEN)).rejects.toThrow(/read failed/);
  });
});

describe("tokenMatches", () => {
  it("matches the same token and nothing else", () => {
    expect(tokenMatches(TOKEN, TOKEN)).toBe(true);
    expect(tokenMatches(`${TOKEN}x`, TOKEN)).toBe(false);
    expect(tokenMatches("", "")).toBe(false);
    expect(tokenMatches(null, null)).toBe(false);
  });
});

// The boundary review on PR 2608: who counts as the member is every team-member
// row of the signed-in person, read so that a failure refuses rather than
// answering "not you".
describe("teamMemberIdsOf", () => {
  it("is every team-member row of the person", async () => {
    script("team_members", { data: [{ id: "tm-1", person_id: "person-1" }, { id: "tm-2", person_id: "person-1" }] });
    expect(await teamMemberIdsOf("person-1")).toEqual(["tm-1", "tm-2"]);
    // An engagement that ended is still them, so no status narrows the read.
    expect(calls[0].filters).toEqual([["in", "person_id", ["person-1"]]]);
  });

  it("is nobody for a sign-in with no person, without reading", async () => {
    expect(await teamMemberIdsOf(null)).toEqual([]);
  });

  it("throws when the read fails, never answering that the person is nobody", async () => {
    script("team_members", { error: { message: "read failed" } });
    await expect(teamMemberIdsOf("person-1")).rejects.toThrow(/read failed/);
  });
});
