import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { builderFor, calls, resetFake, script, type Scripted } from "@/kernel/data/testing/fake-company-os";

// I2.299.4. Joining through a link at the action seam, with the database, the
// auth admin client, the link minting and the email faked: what a person
// opening a join link would notice (the page's answer, the email they get)
// and what an admin would then find (People, the team row, the login, the
// joiner row), and what a refused or failed join leaves behind: nothing.
const auth = { users: [] as { id: string; email: string | null }[], deleted: [] as string[] };
const rpcs: { fn: string; args: unknown }[] = [];
const rpcAnswers: Record<string, Scripted[]> = {};
vi.mock("@/kernel/data/supabase", () => ({
  companyOs: {
    from: (table: string) => builderFor(table),
    rpc: async (fn: string, args: unknown) => {
      rpcs.push({ fn, args });
      const next = rpcAnswers[fn]?.shift();
      if (!next) throw new Error(`unscripted rpc ${fn}`);
      return { data: next.data ?? null, error: next.error ?? null };
    },
  },
  supabase: {
    auth: {
      admin: {
        deleteUser: async (id: string) => {
          auth.deleted.push(id);
          return { error: null };
        },
      },
    },
  },
}));
vi.mock("./access-invite", () => ({ listAuthUsers: async () => auth.users }));
const audits: { context?: Record<string, unknown> }[] = [];
const auditing = { throws: false };
vi.mock("@/kernel/audit/audit", () => ({
  recordAudit: async (a: (typeof audits)[number]) => {
    if (auditing.throws) throw new Error("audit log unavailable");
    audits.push(a);
  },
}));
vi.mock("@/kernel/identity/writes", () => ({
  insertPeople: (row: unknown) => builderFor("people").insert(row),
  deletePeople: () => builderFor("people").delete(),
  insertTeamMembers: (row: unknown) => builderFor("team_members").insert(row),
  deleteTeamMembers: () => builderFor("team_members").delete(),
  updatePeople: (patch: unknown) => builderFor("people").update(patch),
}));
const logins: { type: string; email: string; redirectTo: string; verifyPath: string; data?: Record<string, unknown> }[] = [];
const minting: { error: string | null } = { error: null };
vi.mock("@/kernel/identity/session", () => ({
  mintVerifyLink: async (p: (typeof logins)[number]) => {
    logins.push(p);
    if (minting.error) return { error: minting.error };
    return { verifyUrl: `https://app.example.com${p.verifyPath}?token_hash=th-1&type=${p.type}`, userId: "u-joiner" };
  },
}));
const emails: { to: string; subject: string; html: string; logBody?: string; logMeta?: Record<string, unknown> }[] = [];
const mail = { accepts: true };
vi.mock("@/kernel/messaging/email", () => ({
  sendTransactionalEmail: async (e: (typeof emails)[number]) => {
    emails.push(e);
    return mail.accepts;
  },
}));
vi.mock("@/kernel/config/site-origin", () => ({ getSiteOrigin: async () => "https://app.example.com" }));
// The notice to the access managers goes out on the bus once a join lands.
const published: { name: string; payload: unknown }[] = [];
const publishing = { throws: false };
vi.mock("@/kernel/events", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/kernel/events")>()),
  publish: async (name: string, payload: unknown) => {
    if (publishing.throws) throw new Error(`publish(${name}): invalid payload`);
    published.push({ name, payload });
  },
}));

import { finishJoinAction, submitJoinAction } from "./join-actions";
import { JOIN_FAILED, JOIN_SEND_FAILED, requireJoinLink } from "./join";
import { sealJoinClaim } from "./join-signed";
import { PORTAL_STATUSES } from "@/kernel/identity/team-statuses";
import { hashJoinToken } from "./join-link-token";
import { ALREADY_ON_TEAM, JOIN_REFUSAL } from "./join-plan";

const TOKEN = "q7Rw2kVx9mTzL4pBn8sYe3q7Rw2kVx9mTzL4pBn8sYe";
const DAY = 24 * 60 * 60 * 1000;
const link = (over: Record<string, unknown> = {}) => ({
  id: "l-1",
  label: "December intake",
  employment_type: "intern",
  allowed_domains: ["example.com"],
  expires_at: new Date(Date.now() + 7 * DAY).toISOString(),
  cap: 20,
  use_count: 2,
  created_by: "p-maker",
  created_at: new Date(Date.now() - DAY).toISOString(),
  revoked_at: null,
  ...over,
});
const JORDAN = { fullName: "Jordan Lee", email: "jordan.lee@example.com" };

/** The join link the guard reads, once per action call. */
const linkRead = (row: Record<string, unknown> | null = link()) => script("join_links", { data: row ? [row] : [] });
const writes = () => calls.filter((c) => ["insert", "update", "upsert", "delete"].includes(c.ops[0]));
const writesTo = (table: string) => writes().filter((c) => c.table === table);
const tablesRead = () => [...new Set(calls.map((c) => c.table))].sort();
const rpcNames = () => rpcs.map((r) => r.fn);
const peopleDeleted = () => writesTo("people").filter((c) => c.ops[0] === "delete");

/** The signed token in the finishing link of the last email sent. */
function tokenFromEmail(): string {
  const match = /\?finish=([A-Za-z0-9_.%-]+)"/.exec(emails[emails.length - 1]?.html ?? "");
  if (!match) throw new Error("no finishing link in the email");
  return decodeURIComponent(match[1]);
}

/** Submit the form for Jordan and return the signed token their email carries. */
async function submitted(): Promise<string> {
  linkRead();
  script("interactions", { data: [] });
  const res = await submitJoinAction(TOKEN, JORDAN);
  if (!res.ok) throw new Error(res.error);
  const signed = tokenFromEmail();
  resetFake();
  emails.length = 0;
  return signed;
}

/**
 * Who Jordan already is: their People rows, then (when there are any) their
 * sign-ins, their live team rows, every team row they ever had, and any Remove of them on this link since the token was issued.
 */
function whoReads(people: Record<string, unknown>[], team: Record<string, unknown>[] = [], removedSince: Record<string, unknown>[] = []) {
  script("people", { data: people });
  if (people.length > 0) {
    script("people", { data: people });
    script("team_members", { data: team.filter((t) => PORTAL_STATUSES.includes(t.status as string)) }, { data: team });
    script("join_link_joiners", { data: removedSince });
  }
}

/** A join that goes all the way: a new People record, the team row, the login link, the joiner row. */
function joinWrites() {
  script("people", { data: { id: "p-jordan" } }); // insert
  script("team_members", { data: { id: "tm-1" } });
  script("people", { data: null }); // link to the login
  script("join_link_joiners", { data: { id: "j-1" } });
}

beforeAll(() => {
  process.env.SUPABASE_SECRET_KEY = "test-only-server-secret";
});

beforeEach(() => {
  resetFake();
  auth.users = [];
  auth.deleted.length = 0;
  rpcs.length = 0;
  for (const k of Object.keys(rpcAnswers)) delete rpcAnswers[k];
  rpcAnswers.claim_join_link_use = [{ data: [link({ use_count: 3 })] }];
  rpcAnswers.release_join_link_use = [{ data: true }];
  audits.length = 0;
  auditing.throws = false;
  logins.length = 0;
  minting.error = null;
  emails.length = 0;
  mail.accepts = true;
  published.length = 0;
  publishing.throws = false;
});

describe("requireJoinLink, the guard of both steps (ADR 0038)", () => {
  it("admits a live link found by its token's hash", async () => {
    linkRead();
    const gate = await requireJoinLink(TOKEN);
    expect(gate).toMatchObject({ ok: true, link: { id: "l-1", employmentType: "intern", createdBy: "p-maker" } });
    expect(calls[0].filters).toContainEqual(["eq", "token_hash", hashJoinToken(TOKEN)]);
  });

  it.each([
    ["unknown", null],
    ["revoked", link({ revoked_at: new Date().toISOString() })],
    ["expired", link({ expires_at: new Date(Date.now() - 1000).toISOString() })],
    ["used up", link({ cap: 2, use_count: 2 })],
  ])("refuses a link that is %s, in the one sentence", async (_state, row) => {
    linkRead(row);
    expect(await requireJoinLink(TOKEN)).toEqual({ ok: false, error: JOIN_REFUSAL, code: "refused" });
  });

  it("refuses a malformed token, or none, before reading anything", async () => {
    expect(await requireJoinLink("not-a-token")).toEqual({ ok: false, error: JOIN_REFUSAL, code: "refused" });
    expect(await requireJoinLink(undefined)).toEqual({ ok: false, error: JOIN_REFUSAL, code: "refused" });
    expect(calls).toEqual([]);
  });
});

describe("submit: the form", () => {
  it("emails Jordan a signed link to finish, and writes nothing", async () => {
    linkRead();
    script("interactions", { data: [] });
    const res = await submitJoinAction(TOKEN, { fullName: " Jordan Lee ", email: "Jordan.Lee@Example.com" });

    expect(res).toEqual({ ok: true, sentTo: "jordan.lee@example.com" });
    expect(emails).toHaveLength(1);
    const [sent] = emails;
    expect(sent.to).toBe("jordan.lee@example.com");
    // Named from NEXT_PUBLIC_ORG_NAME (vitest.setup.ts sets "Acme Inc"), never a hard-coded company.
    expect(sent.subject).toBe("Finish joining Acme Inc Team workspace");
    expect(sent.html).toContain("You asked to join the Acme Inc Team workspace with this email address.");
    expect(sent.html).toContain(`href="https://app.example.com/team/join/${TOKEN}?finish=`);
    expect(sent.html).toContain("Hi Jordan Lee,");
    expect(sent.html).toContain("The link works for an hour.");
    // The log keeps the email without the link, under the source the throttle reads back.
    expect(sent.logMeta).toEqual({ source: "join_link" });
    expect(sent.logBody).not.toContain("finish=");
    expect(writes()).toEqual([]);
    expect(rpcs).toEqual([]);
  });

  it("puts no email or name in the finishing link: what the email carries is sealed, so logs of the address show nothing", async () => {
    linkRead();
    script("interactions", { data: [] });
    await submitJoinAction(TOKEN, JORDAN);
    const sealed = tokenFromEmail();
    expect(sealed).toMatch(/^[A-Za-z0-9_-]+$/);
    const decoded = Buffer.from(sealed, "base64url").toString("latin1").toLowerCase();
    expect(decoded).not.toContain("jordan");
    expect(decoded).not.toContain("example.com");
  });

  it("never reads who the email is, so it answers a colleague's address as it answers a stranger's", async () => {
    linkRead();
    script("interactions", { data: [] });
    await submitJoinAction(TOKEN, JORDAN);
    expect(tablesRead()).toEqual(["interactions", "join_links"]);
  });

  it("reads the throttle for this address over the last ten minutes, from the sent-email log", async () => {
    linkRead();
    script("interactions", { data: [] });
    const TEN_MINUTES = 10 * 60 * 1000;
    const before = Date.now();
    await submitJoinAction(TOKEN, JORDAN);
    const after = Date.now();
    const read = calls.find((c) => c.table === "interactions")!;
    expect(read.filters).toContainEqual(["eq", "kind", "email"]);
    expect(read.filters).toContainEqual(["eq", "metadata->>source", "join_link"]);
    expect(read.filters).toContainEqual(["eq", "metadata->>to", "jordan.lee@example.com"]);
    const since = Date.parse(read.filters.find((f) => f[0] === "gte" && f[1] === "occurred_at")?.[2] as string);
    expect(since).toBeGreaterThanOrEqual(before - TEN_MINUTES);
    expect(since).toBeLessThanOrEqual(after - TEN_MINUTES);
  });

  it("sends nothing when a join email went to the address minutes ago, and still says check your email", async () => {
    linkRead();
    script("interactions", { data: [{ id: "i-1" }] });
    expect(await submitJoinAction(TOKEN, JORDAN)).toEqual({ ok: true, sentTo: "jordan.lee@example.com" });
    expect(emails).toEqual([]);
  });

  it("refuses an email at a domain the link does not allow, in the one sentence, sending nothing", async () => {
    linkRead();
    expect(await submitJoinAction(TOKEN, { fullName: "Jordan Lee", email: "jordan@example.org" })).toEqual({ ok: false, error: JOIN_REFUSAL, code: "refused" });
    expect(emails).toEqual([]);
    expect(tablesRead()).toEqual(["join_links"]);
  });

  it.each([
    ["unknown", null],
    ["revoked", link({ revoked_at: new Date().toISOString() })],
    ["expired", link({ expires_at: new Date(Date.now() - 1000).toISOString() })],
    ["used up", link({ cap: 2, use_count: 2 })],
  ])("refuses a link that is %s before it reads the form, in the one sentence", async (_state, row) => {
    linkRead(row);
    expect(await submitJoinAction(TOKEN, JORDAN)).toEqual({ ok: false, error: JOIN_REFUSAL, code: "refused" });
    expect(tablesRead()).toEqual(["join_links"]);
    expect(emails).toEqual([]);
  });

  it("answers a dead link with the refusal even when the form is nonsense: the guard comes first", async () => {
    linkRead(null);
    expect(await submitJoinAction(TOKEN, "not a form")).toEqual({ ok: false, error: JOIN_REFUSAL, code: "refused" });
    linkRead(null);
    expect(await finishJoinAction(TOKEN, "not a token")).toEqual({ ok: false, error: JOIN_REFUSAL, code: "refused" });
    expect(tablesRead()).toEqual(["join_links"]);
  });

  it("asks again for a name or an email that will not do, once the link is admitted", async () => {
    linkRead();
    expect(await submitJoinAction(TOKEN, { fullName: "Jordan Lee", email: "jordan" })).toEqual({ ok: false, error: "Give your work email.", code: "invalid" });
    linkRead();
    expect(await submitJoinAction(TOKEN, { fullName: "J", email: "jordan@example.com" })).toEqual({ ok: false, error: "Give your full name.", code: "invalid" });
    expect(emails).toEqual([]);
  });

  it("says so when the email could not be sent", async () => {
    mail.accepts = false;
    linkRead();
    script("interactions", { data: [] });
    expect(await submitJoinAction(TOKEN, JORDAN)).toEqual({ ok: false, error: JOIN_SEND_FAILED, code: "failed" });
  });
});

describe("finish: the button behind the emailed link", () => {
  it("joins someone new end to end: People, a pre_start team row with no roles, the login, the joiner row", async () => {
    const signed = await submitted();
    linkRead();
    whoReads([]);
    joinWrites();

    const res = await finishJoinAction(TOKEN, signed);

    expect(res).toEqual({
      ok: true,
      next: "https://app.example.com/api/auth/callback?token_hash=th-1&type=invite&next=%2Fteam%2Fchange-password",
    });
    expect(writesTo("people")[0].payloads[0]).toEqual({ email: "jordan.lee@example.com", full_name: "Jordan Lee", source: "join_link" });
    expect(writesTo("team_members")[0].payloads[0]).toEqual({ person_id: "p-jordan", employment_type: "intern", status: "pre_start" });
    // The login is an invitation's, its marker naming the link's maker as the inviter and no grants.
    expect(logins).toHaveLength(1);
    expect(logins[0]).toMatchObject({ type: "invite", email: "jordan.lee@example.com", redirectTo: "/team/change-password" });
    expect(logins[0].data).toEqual({ access_invite: { grant_ids: [], inviter_person_id: "p-maker", landing: "team", team_member_id: "tm-1" } });
    expect(writesTo("people")[1].payloads[0]).toEqual({ auth_user_id: "u-joiner" });
    expect(writesTo("people")[1].filters).toContainEqual(["eq", "id", "p-jordan"]);
    expect(writesTo("join_link_joiners")[0].payloads[0]).toMatchObject({ link_id: "l-1", person_id: "p-jordan", team_member_id: "tm-1" });
    expect(writes().map((c) => c.table)).not.toContain("access_role_assignments");
    // No second email: the joiner goes straight to set a password.
    expect(emails).toEqual([]);
    expect(audits[0].context).toMatchObject({ action: "join_link_join", link_id: "l-1", inviter_person_id: "p-maker" });
  });

  it("makes a CRM contact's People record their team record instead of a second one", async () => {
    const signed = await submitted();
    linkRead();
    whoReads([{ id: "p-contact", auth_user_id: null }], []);
    script("team_members", { data: { id: "tm-1" } });
    script("people", { data: null });
    script("join_link_joiners", { data: { id: "j-1" } });

    expect((await finishJoinAction(TOKEN, signed)).ok).toBe(true);
    expect(writesTo("people").map((c) => c.ops[0])).toEqual(["update"]);
    expect(writesTo("team_members")[0].payloads[0]).toMatchObject({ person_id: "p-contact" });
    expect(writesTo("join_link_joiners")[0].payloads[0]).toMatchObject({ person_id: "p-contact" });
  });

  // A Remove unlinks People, deletes the login and the team row, and keeps the
  // People record, so the address reads as a CRM contact again. The emailed token
  // is still within its hour, and must not let them straight back in.
  it("refuses a token issued before a Remove of this address on this link, writing nothing and claiming nothing", async () => {
    const before = Date.now();
    const signed = await submitted();
    linkRead();
    whoReads([{ id: "p-jordan", auth_user_id: null }], [], [{ id: "j-1" }]);

    expect(await finishJoinAction(TOKEN, signed)).toEqual({ ok: false, error: JOIN_REFUSAL, code: "refused" });
    expect(writes()).toEqual([]);
    expect(rpcs).toEqual([]);
    const read = calls.find((c) => c.table === "join_link_joiners")!;
    expect(read.filters).toContainEqual(["eq", "link_id", "l-1"]);
    expect(read.filters).toContainEqual(["in", "person_id", ["p-jordan"]]);
    // Compared with when the token was issued (to the second), not with now.
    const since = Date.parse(read.filters.find((f) => f[0] === "gte" && f[1] === "removed_at")?.[2] as string);
    expect(since).toBeGreaterThanOrEqual(Math.floor(before / 1000) * 1000);
    expect(since).toBeLessThanOrEqual(Date.now());
  });

  it("tells current staff to sign in, and writes nothing", async () => {
    const signed = await submitted();
    linkRead();
    whoReads([{ id: "p-jordan", auth_user_id: "u-jordan" }], [{ person_id: "p-jordan", status: "pre_start" }]);
    expect(await finishJoinAction(TOKEN, signed)).toEqual({ ok: false, error: ALREADY_ON_TEAM, code: "on-team" });
    expect(writes()).toEqual([]);
    expect(rpcs).toEqual([]);
  });

  it.each([
    ["someone who has left", [{ id: "p-jordan", auth_user_id: null }], [{ person_id: "p-jordan", status: "alumni" }], []],
    ["a terminated team member", [{ id: "p-jordan", auth_user_id: null }], [{ person_id: "p-jordan", status: "terminated" }], []],
    ["a login that is not staff", [], [], [{ id: "u-portal", email: "Jordan.Lee@example.com" }]],
    ["a People record linked to a login", [{ id: "p-jordan", auth_user_id: "u-portal" }], [], []],
  ])("refuses %s in the one sentence, writing nothing and claiming nothing", async (_who, people, team, users) => {
    const signed = await submitted();
    auth.users = users;
    linkRead();
    whoReads(people, team);
    expect(await finishJoinAction(TOKEN, signed)).toEqual({ ok: false, error: JOIN_REFUSAL, code: "refused" });
    expect(writes()).toEqual([]);
    expect(rpcs).toEqual([]);
  });

  it("refuses a tampered token without asking who the email is", async () => {
    const signed = await submitted();
    // A character in the middle carries six whole bits, so the bytes change.
    const tampered = `${signed.slice(0, 20)}${signed[20] === "A" ? "B" : "A"}${signed.slice(21)}`;
    linkRead();
    expect(await finishJoinAction(TOKEN, tampered)).toEqual({ ok: false, error: JOIN_REFUSAL, code: "refused" });
    expect(tablesRead()).toEqual(["join_links"]);
    expect(rpcs).toEqual([]);
  });

  it("refuses a token past its hour", async () => {
    const hourAndMore = Math.floor(Date.now() / 1000) - 3601;
    const expired = await sealJoinClaim({ linkId: "l-1", email: "jordan.lee@example.com", fullName: "Jordan Lee" }, hourAndMore);
    linkRead();
    expect(await finishJoinAction(TOKEN, expired)).toEqual({ ok: false, error: JOIN_REFUSAL, code: "refused" });
    expect(rpcs).toEqual([]);
  });

  it("refuses a token sealed for another link", async () => {
    const other = await sealJoinClaim({ linkId: "l-other", email: "jordan.lee@example.com", fullName: "Jordan Lee" });
    linkRead();
    expect(await finishJoinAction(TOKEN, other)).toEqual({ ok: false, error: JOIN_REFUSAL, code: "refused" });
    expect(rpcs).toEqual([]);
  });

  it("refuses an email whose domain the link no longer allows", async () => {
    const signed = await submitted();
    linkRead(link({ allowed_domains: ["example.org"] }));
    expect(await finishJoinAction(TOKEN, signed)).toEqual({ ok: false, error: JOIN_REFUSAL, code: "refused" });
    expect(rpcs).toEqual([]);
  });

  it("refuses when the link was revoked after the email went out: a revoke closes the door", async () => {
    const signed = await submitted();
    linkRead(link({ revoked_at: new Date().toISOString() }));
    expect(await finishJoinAction(TOKEN, signed)).toEqual({ ok: false, error: JOIN_REFUSAL, code: "refused" });
    expect(tablesRead()).toEqual(["join_links"]);
    expect(rpcs).toEqual([]);
  });

  it("refuses when the database will not give a use (the cap filled meanwhile), writing nothing", async () => {
    const signed = await submitted();
    rpcAnswers.claim_join_link_use = [{ data: [] }];
    linkRead();
    whoReads([]);
    expect(await finishJoinAction(TOKEN, signed)).toEqual({ ok: false, error: JOIN_REFUSAL, code: "refused" });
    expect(writes()).toEqual([]);
    expect(rpcNames()).toEqual(["claim_join_link_use"]);
  });
});

// db-review on I2.299.2: release_join_link_use checks no claim identity, so a
// second call lets a link admit one more than its cap. Finish hands a use back
// exactly once, and only when the join fails after a claim that succeeded.
// I2.299.5, review item 14. The notice to the access managers goes out after
// the joiner row, and nothing about it may undo a join that has landed.
describe("the notice of a join", () => {
  it("is published once the join lands, naming the joiner, the link and the team row", async () => {
    const signed = await submitted();
    linkRead();
    whoReads([]);
    joinWrites();
    await finishJoinAction(TOKEN, signed);
    expect(published).toEqual([
      { name: "join_link.joined", payload: { teamMemberId: "tm-1", personId: "p-jordan", name: "Jordan Lee", linkLabel: "December intake" } },
    ]);
  });

  it("cannot undo the join: when publishing throws, the join still answers ok and nothing is taken back", async () => {
    const signed = await submitted();
    publishing.throws = true;
    linkRead();
    whoReads([]);
    joinWrites();

    const res = await finishJoinAction(TOKEN, signed);

    expect(res).toEqual({ ok: true, next: "https://app.example.com/api/auth/callback?token_hash=th-1&type=invite&next=%2Fteam%2Fchange-password" });
    expect(rpcNames()).toEqual(["claim_join_link_use"]);
    expect(auth.deleted).toEqual([]);
    expect(writes().filter((c) => c.ops[0] === "delete")).toEqual([]);
    expect(writesTo("join_link_joiners")).toHaveLength(1);
  });
});

describe("handing a claimed use back", () => {
  it("is never done on a join that succeeds", async () => {
    const signed = await submitted();
    linkRead();
    whoReads([]);
    joinWrites();
    await finishJoinAction(TOKEN, signed);
    expect(rpcNames()).toEqual(["claim_join_link_use"]);
  });

  it("is never done on a refusal before the claim", async () => {
    const signed = await submitted();
    linkRead();
    whoReads([{ id: "p-jordan", auth_user_id: null }], [{ person_id: "p-jordan", status: "alumni" }]);
    await finishJoinAction(TOKEN, signed);
    expect(rpcNames()).toEqual([]);
  });

  it("is done once when the team row cannot be written, and nothing is left on the team", async () => {
    const signed = await submitted();
    linkRead();
    whoReads([]);
    script("people", { data: { id: "p-jordan" } });
    script("team_members", { error: { message: "violates check constraint" } });
    script("people", { data: null }); // undo: delete the People record it made

    expect(await finishJoinAction(TOKEN, signed)).toEqual({ ok: false, error: JOIN_FAILED, code: "failed" });
    expect(rpcNames()).toEqual(["claim_join_link_use", "release_join_link_use"]);
    expect(rpcs[1].args).toEqual({ p_link_id: "l-1" });
    expect(logins).toEqual([]);
    expect(peopleDeleted()[0].filters).toContainEqual(["eq", "id", "p-jordan"]);
  });

  it("is done once when the joiner row cannot be written, after the login, the team row and the People link are taken back", async () => {
    const signed = await submitted();
    linkRead();
    whoReads([]);
    script("people", { data: { id: "p-jordan" } });
    script("team_members", { data: { id: "tm-1" } });
    script("people", { data: null });
    script("join_link_joiners", { error: { message: "duplicate key" } });
    script("people", { data: null }); // undo: unlink the login
    script("team_members", { data: null }); // undo: delete the team row
    script("people", { data: null }); // undo: delete the People record it made

    expect(await finishJoinAction(TOKEN, signed)).toEqual({ ok: false, error: JOIN_FAILED, code: "failed" });
    expect(rpcNames()).toEqual(["claim_join_link_use", "release_join_link_use"]);
    expect(writesTo("people").filter((c) => c.ops[0] === "update").at(-1)?.payloads[0]).toEqual({ auth_user_id: null });
    expect(auth.deleted).toEqual(["u-joiner"]);
    const removed = writesTo("team_members").find((c) => c.ops[0] === "delete")!;
    expect(removed.filters).toContainEqual(["eq", "id", "tm-1"]);
    expect(audits).toEqual([]);
  });

  it("is done once when the audit throws after the joiner row, and the joiner row is taken back first", async () => {
    const signed = await submitted();
    auditing.throws = true;
    linkRead();
    whoReads([]);
    joinWrites();
    script("join_link_joiners", { data: null }); // undo: delete the joiner row
    script("people", { data: null }); // undo: unlink the login
    script("team_members", { data: null }); // undo: delete the team row
    script("people", { data: null }); // undo: delete the People record it made

    expect(await finishJoinAction(TOKEN, signed)).toEqual({ ok: false, error: JOIN_FAILED, code: "failed" });
    expect(rpcNames()).toEqual(["claim_join_link_use", "release_join_link_use"]);
    const joinerGone = writesTo("join_link_joiners").find((c) => c.ops[0] === "delete")!;
    expect(joinerGone.filters).toContainEqual(["eq", "id", "j-1"]);
    // The joiner row names the team row, so it goes before it.
    const teamGone = writesTo("team_members").find((c) => c.ops[0] === "delete")!;
    expect(joinerGone.resolvedAt!).toBeLessThan(teamGone.resolvedAt!);
    expect(auth.deleted).toEqual(["u-joiner"]);
  });

  it("is done once when the login cannot be made, and the team row it added is taken back", async () => {
    const signed = await submitted();
    minting.error = "rate limited";
    linkRead();
    whoReads([]);
    script("people", { data: { id: "p-jordan" } });
    script("team_members", { data: { id: "tm-1" } });
    script("team_members", { data: null }); // undo: delete the team row
    script("people", { data: null }); // undo: delete the People record it made

    expect(await finishJoinAction(TOKEN, signed)).toEqual({ ok: false, error: JOIN_FAILED, code: "failed" });
    expect(rpcNames()).toEqual(["claim_join_link_use", "release_join_link_use"]);
    expect(auth.deleted).toEqual([]);
    expect(writesTo("team_members").map((c) => c.ops[0])).toEqual(["insert", "delete"]);
  });
});

// Two Finish presses at the same instant for a new address each find nobody,
// claim a use and make a People record; the second login fails. The failed join
// must take its own People record back, or People keeps a duplicate. It must
// never delete a record that was there before the join (a CRM contact).
describe("the People record a failed join leaves", () => {
  it("is none when the join made it: the second press of a new address leaves no duplicate, and the use is handed back once", async () => {
    const signed = await submitted();
    minting.error = "A user with this email address has already been registered";
    linkRead();
    whoReads([]);
    script("people", { data: { id: "p-jordan-2" } });
    script("team_members", { data: { id: "tm-2" } });
    script("team_members", { data: null }); // undo: delete the team row
    script("people", { data: null }); // undo: delete the People record it made

    expect(await finishJoinAction(TOKEN, signed)).toEqual({ ok: false, error: JOIN_FAILED, code: "failed" });
    expect(writesTo("people").map((c) => c.ops[0])).toEqual(["insert", "delete"]);
    expect(peopleDeleted()[0].filters).toContainEqual(["eq", "id", "p-jordan-2"]);
    // The People record goes after the team row that names it.
    const teamGone = writesTo("team_members").find((c) => c.ops[0] === "delete")!;
    expect(teamGone.resolvedAt!).toBeLessThan(peopleDeleted()[0].resolvedAt!);
    expect(rpcNames()).toEqual(["claim_join_link_use", "release_join_link_use"]);
  });

  it("is the CRM contact's own record, unlinked from the login and kept, when the join reused it", async () => {
    const signed = await submitted();
    linkRead();
    whoReads([{ id: "p-contact", auth_user_id: null }], []);
    script("team_members", { data: { id: "tm-1" } });
    script("people", { data: null }); // link to the login
    script("join_link_joiners", { error: { message: "duplicate key" } });
    script("people", { data: null }); // undo: unlink the login
    script("team_members", { data: null }); // undo: delete the team row

    expect(await finishJoinAction(TOKEN, signed)).toEqual({ ok: false, error: JOIN_FAILED, code: "failed" });
    expect(peopleDeleted()).toEqual([]);
    const unlinked = writesTo("people").at(-1)!;
    expect(unlinked.payloads[0]).toEqual({ auth_user_id: null });
    expect(unlinked.filters).toContainEqual(["eq", "id", "p-contact"]);
    expect(auth.deleted).toEqual(["u-joiner"]);
    expect(rpcNames()).toEqual(["claim_join_link_use", "release_join_link_use"]);
  });
});
