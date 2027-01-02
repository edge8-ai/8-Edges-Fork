import { beforeEach, describe, expect, it, vi } from "vitest";
import { calls, fakeSupabase, resetFake, script } from "@/kernel/data/testing/fake-company-os";

// Who a broadcast may reach, twice: when its list is built, and again just
// before each email. A failed read is never read as an answer: an audience cut
// short would look complete, and a recipient marked "skipped" over an outage
// would never be mailed.
vi.mock("@/kernel/data/supabase", () => fakeSupabase());
vi.mock("./delivery-history", () => ({
  suppressedAddresses: async () => ({ addresses: new Set(["bounced@example.com"]) }),
  hardFailureReason: async () => ({ verdict: "send" }),
}));

const { checkSendGate, resolveAudience } = await import("./broadcasts");

const person = (id: string, over: Record<string, unknown> = {}) => ({
  id, display_name: `Person ${id}`, preferred_name: null, full_name: null, email: `${id}@example.com`,
  persona: null, do_not_contact: false, is_team_member: false, marketing_consent: "subscribed", archived_at: null, ...over,
});

beforeEach(resetFake);

describe("resolveAudience", () => {
  it("asks only for people who agreed and are not archived, and drops whoever may not be mailed", async () => {
    script("people", { data: [person("a"), person("b", { do_not_contact: true }), person("c", { email: "Bounced@example.com" }), person("d", { persona: "job_seeker" })] });
    expect(await resolveAudience({ personas: ["client"] })).toEqual({ members: [{ personId: "a", email: "a@example.com", name: "Person a" }] });
    expect(calls[0].filters).toEqual([["is", "archived_at", null], ["eq", "marketing_consent", "subscribed"], ["in", "persona", ["client"]]]);
  });

  it("keeps a saved audience to its own people, and an empty one to nobody", async () => {
    script("people", { data: [person("a")] });
    await resolveAudience({}, null, ["a"]);
    expect(calls[0].filters).toContainEqual(["in", "id", ["a"]]);
    resetFake();
    expect(await resolveAudience({}, null, [])).toEqual({ members: [] });
    expect(calls).toEqual([]);
  });

  it("answers the failure, and no members, when the read fails", async () => {
    script("people", { error: { message: "timeout" } });
    expect(await resolveAudience({})).toEqual({ members: [], error: "timeout" });
  });
});

describe("checkSendGate", () => {
  const gate = (row: Record<string, unknown> | null) => {
    script("people", { data: row ? [row] : [] });
    return checkSendGate("a", "a@example.com");
  };

  it("sends to somebody who agreed", async () => {
    expect(await gate(person("a"))).toEqual({ verdict: "send" });
  });

  it.each([
    ["contact archived", person("a", { archived_at: "2026-12-01T00:00:00Z" })],
    ["unsubscribed", person("a", { marketing_consent: "unsubscribed" })],
    ["no marketing consent", person("a", { marketing_consent: "never_asked" })],
    ["do not contact", person("a", { do_not_contact: true })],
    ["persona job_seeker", person("a", { persona: "job_seeker" })],
    ["person no longer exists", null],
  ])("suppresses: %s", async (reason, row) => {
    expect(await gate(row)).toEqual({ verdict: "suppress", reason });
  });

  it("calls a failed read an error, so the recipient stays pending", async () => {
    script("people", { error: { message: "timeout" } });
    expect(await checkSendGate("a", "a@example.com")).toEqual({ verdict: "error", message: "timeout" });
  });
});
