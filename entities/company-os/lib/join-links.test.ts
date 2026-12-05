import { beforeEach, describe, expect, it, vi } from "vitest";
import type { z } from "zod";
import { builderFor, calls, resetFake, script } from "@/kernel/data/testing/fake-company-os";

// I2.299.3. Making, listing and revoking a join link at the lib seam, with the
// database, the email sender and the audit faked: what an admin pressing
// Create or Revoke would notice in join_links and in the address they are
// shown, and what the join page's lookup (I2.299.4) accepts.
vi.mock("@/kernel/data/supabase", () => ({ companyOs: { from: (table: string) => builderFor(table) } }));
const audits: { table: string; operation: string; newData?: Record<string, unknown> | null }[] = [];
vi.mock("@/kernel/audit/audit", () => ({ recordAudit: async (a: (typeof audits)[number]) => void audits.push(a) }));
const mail = { on: true };
vi.mock("@/kernel/messaging/email", () => ({ canSendEmail: () => mail.on }));
vi.mock("@/kernel/config/site-origin", () => ({ getSiteOrigin: async () => "https://app.example.com" }));

import type { RequestAccess } from "@/kernel/identity/access-request";
import { createJoinLink, defaultJoinDomain, findLiveJoinLink, JOIN_LINKS_NEED_EMAIL, loadJoinLinks, revokeJoinLink } from "./join-links";
import { hashJoinToken } from "./join-link-token";
import { NewJoinLinkInput } from "./join-link-plan";

const access = { roles: [], user: { id: "auth-boss", email: "avery@example.com" }, personId: "p-boss" } as unknown as RequestAccess;
const NOW = new Date("2026-12-03T08:00:00.000Z");
// What the create action hands on: the drawer's fields, parsed by its schema.
const input = (over: Partial<z.input<typeof NewJoinLinkInput>> = {}): NewJoinLinkInput =>
  NewJoinLinkInput.parse({ label: "January starters", employmentType: "full_time", allowedDomains: "Example.com, @EXAMPLE.org", days: 7, cap: 20, ...over });
const inserted = () => calls.filter((c) => c.table === "join_links" && c.ops[0] === "insert").map((c) => c.payloads[0] as Record<string, unknown>);
const link = (over: Record<string, unknown> = {}) => ({
  id: "l-1",
  label: "December intake",
  employment_type: "full_time",
  allowed_domains: ["example.com"],
  expires_at: "2026-12-10T08:00:00.000Z",
  cap: 20,
  use_count: 2,
  created_by: "p-boss",
  created_at: "2026-12-03T08:00:00.000Z",
  revoked_at: null,
  ...over,
});

beforeEach(() => {
  resetFake();
  audits.length = 0;
  mail.on = true;
});

describe("createJoinLink", () => {
  it("makes a link and shows its address once, storing only the token's hash", async () => {
    script("join_links", { data: { id: "l-new" } });
    const res = await createJoinLink(access, input(), NOW);
    if (!res.ok) throw new Error(res.error);

    const token = res.address.replace("https://app.example.com/team/join/", "");
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const [row] = inserted();
    expect(row.token_hash).toBe(hashJoinToken(token));
    expect(row.token_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(row)).not.toContain(token);
    expect(row).toMatchObject({ label: "January starters", employment_type: "full_time", cap: 20, created_by: "p-boss" });
    // Nothing that would let a reader of the audit log join is written there.
    expect(JSON.stringify(audits)).not.toContain(token);
    expect(JSON.stringify(audits)).not.toContain(row.token_hash as string);
    expect(res.link).toMatchObject({ id: "l-new", label: "January starters", allowedDomains: ["example.com", "example.org"], cap: 20, useCount: 0, createdBy: "p-boss" });
  });

  it("lower-cases the allowed domains before they are written", async () => {
    script("join_links", { data: { id: "l-new" } });
    await createJoinLink(access, input(), NOW);
    expect(inserted()[0].allowed_domains).toEqual(["example.com", "example.org"]);
  });

  it("writes created_at and expires_at from one clock, so a 30-day link passes the database's 30-day window", async () => {
    script("join_links", { data: { id: "l-new" } });
    await createJoinLink(access, input({ days: 30 }), NOW);
    const [row] = inserted();
    // join_links_expiry_window: expires_at > created_at and expires_at - created_at <= interval '30 days'.
    const span = Date.parse(row.expires_at as string) - Date.parse(row.created_at as string);
    expect(row.created_at).toBe(NOW.toISOString());
    expect(span).toBeGreaterThan(0);
    expect(span).toBeLessThanOrEqual(30 * 24 * 60 * 60 * 1000);
  });

  it("makes a different token every time", async () => {
    script("join_links", { data: { id: "l-1" } }, { data: { id: "l-2" } });
    const a = await createJoinLink(access, input(), NOW);
    const b = await createJoinLink(access, input(), NOW);
    expect(a.ok && b.ok && a.address !== b.address).toBe(true);
  });

  it("refuses on an instance that cannot send email, writing nothing", async () => {
    mail.on = false;
    expect(await createJoinLink(access, input(), NOW)).toEqual({ ok: false, error: JOIN_LINKS_NEED_EMAIL });
    expect(inserted()).toEqual([]);
  });

  it("reports a refused insert rather than an address that opens nothing", async () => {
    script("join_links", { error: { message: "violates check constraint" } });
    const res = await createJoinLink(access, input(), NOW);
    expect(res).toEqual({ ok: false, error: "The link could not be made: violates check constraint" });
  });
});

describe("loadJoinLinks", () => {
  it("lists the live links with who made each, and leaves out a used-up one", async () => {
    script("join_links", { data: [link(), link({ id: "l-full", label: "Full", cap: 2, use_count: 2 }), link({ id: "l-open", label: "Interns 2027", cap: null, use_count: 0 })] });
    script("people", { data: [{ id: "p-boss", full_name: "Avery Example", display_name: null, preferred_name: null, email: "avery@example.com" }] });
    const links = await loadJoinLinks(NOW);
    expect(links.map((l) => [l.label, l.useCount, l.cap, l.madeBy])).toEqual([
      ["December intake", 2, 20, "Avery Example"],
      ["Interns 2027", 0, null, "Avery Example"],
    ]);
    const read = calls.find((c) => c.table === "join_links")!;
    expect(read.filters).toContainEqual(["is", "revoked_at", null]);
    expect(read.filters).toContainEqual(["gt", "expires_at", NOW.toISOString()]);
  });

  it("throws on a failed read instead of showing no links", async () => {
    script("join_links", { error: { message: "timeout" } });
    await expect(loadJoinLinks(NOW)).rejects.toThrow();
  });
});

describe("revokeJoinLink", () => {
  it("stamps who revoked the link and when, only while it is still on", async () => {
    script("join_links", { data: [{ id: "l-1", label: "December intake" }] });
    const res = await revokeJoinLink(access, "l-1", NOW);
    expect(res).toEqual({ ok: true, message: "December intake is revoked. Its address no longer works." });
    const write = calls.find((c) => c.table === "join_links" && c.ops[0] === "update")!;
    expect(write.payloads[0]).toEqual({ revoked_at: NOW.toISOString(), revoked_by: "p-boss" });
    expect(write.filters).toContainEqual(["eq", "id", "l-1"]);
    expect(write.filters).toContainEqual(["is", "revoked_at", null]);
    expect(audits).toHaveLength(1);
  });

  it("says so when the link is already off", async () => {
    script("join_links", { data: [] });
    expect(await revokeJoinLink(access, "l-1", NOW)).toEqual({ ok: false, error: "That link is already turned off." });
    expect(audits).toHaveLength(0);
  });
});

describe("findLiveJoinLink, the join page's lookup", () => {
  const token = "q7Rw2kVx9mTzL4pBn8sYe3q7Rw2kVx9mTzL4pBn8sYe";

  it("finds a live link by its token's hash", async () => {
    script("join_links", { data: [link()] });
    const found = await findLiveJoinLink(token, NOW);
    expect(found).toMatchObject({ id: "l-1", label: "December intake", employmentType: "full_time", allowedDomains: ["example.com"], createdBy: "p-boss" });
    expect(calls[0].filters).toContainEqual(["eq", "token_hash", hashJoinToken(token)]);
  });

  it.each([
    ["unknown", []],
    ["revoked", [link({ revoked_at: "2026-12-04T00:00:00.000Z" })]],
    ["expired", [link({ expires_at: "2026-12-03T07:59:59.000Z" })]],
    ["expiring this instant", [link({ expires_at: NOW.toISOString() })]],
    ["used up", [link({ cap: 2, use_count: 2 })]],
  ])("refuses a link that is %s", async (_state, rows) => {
    script("join_links", { data: rows });
    expect(await findLiveJoinLink(token, NOW)).toBeNull();
  });

  it("refuses a malformed token before reading anything", async () => {
    expect(await findLiveJoinLink("not-a-token", NOW)).toBeNull();
    expect(await findLiveJoinLink(`${token}x`, NOW)).toBeNull();
    expect(calls).toEqual([]);
  });

  it("throws on a failed read instead of refusing", async () => {
    script("join_links", { error: { message: "timeout" } });
    await expect(findLiveJoinLink(token, NOW)).rejects.toThrow();
  });
});

describe("defaultJoinDomain", () => {
  it.each([
    ["avery@Example.com", "example.com"],
    ["avery@gmail.com", ""],
    [null, ""],
  ])("fills %j as %j", (email, domain) => {
    expect(defaultJoinDomain(email)).toBe(domain);
  });
});
