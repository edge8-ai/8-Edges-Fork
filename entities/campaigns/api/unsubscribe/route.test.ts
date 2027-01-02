import { beforeEach, describe, expect, it, vi } from "vitest";
import { builderFor, calls, fakeSupabase, resetFake, script } from "@/kernel/data/testing/fake-company-os";

// Opting out must never look done when it is not: a failed read answers 500,
// which mail clients retry, and not "Unknown contact", which they do not.
vi.mock("@/kernel/data/supabase", () => fakeSupabase());
vi.mock("@/entities/campaigns/lib/marketing-email", () => ({ verifyUnsubscribeToken: (token: string) => (token === "good" ? "p1" : null) }));
vi.mock("@/kernel/identity/writes", () => ({ updatePeople: (patch: unknown) => builderFor("people").update(patch) }));
vi.mock("@/kernel/messaging/writes", () => ({ insertInteractions: async () => ({ error: null }) }));

const { POST } = await import("./route");
const post = () => POST(new Request("https://example.com/api/unsubscribe/?token=good", { method: "POST" }));
const writes = () => calls.filter((c) => c.ops[0] === "update");

beforeEach(resetFake);

describe("unsubscribe", () => {
  it("records the opt-out of somebody still subscribed", async () => {
    script("people", { data: [{ id: "p1", marketing_consent: "subscribed" }] }, { error: null });
    expect((await post()).status).toBe(200);
    expect(writes()[0].payloads[0]).toMatchObject({ marketing_consent: "unsubscribed", marketing_consent_source: "unsubscribe_link" });
    expect(writes()[0].filters).toEqual([["eq", "id", "p1"]]);
  });

  it("answers a repeat as done, without writing again", async () => {
    script("people", { data: [{ id: "p1", marketing_consent: "unsubscribed" }] });
    expect(await (await post()).json()).toEqual({ ok: true, already: true });
    expect(writes()).toEqual([]);
  });

  it("tells a failed read from a contact who is not there", async () => {
    script("people", { error: { message: "timeout" } });
    expect((await post()).status).toBe(500);
    script("people", { data: [] });
    expect((await post()).status).toBe(404);
    expect(writes()).toEqual([]);
  });
});
