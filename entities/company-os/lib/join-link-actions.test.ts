import { beforeEach, describe, expect, it, vi } from "vitest";

// I2.299.3. The Join links card's two actions ask for access.manage before
// anything else, and parse their input before the lib sees it.
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
const asked: string[] = [];
let refused = false;
vi.mock("@/kernel/identity/access-request", () => ({
  requirePermission: async (p: string) => {
    asked.push(p);
    if (refused) throw new Error("refused");
    return { roles: [], user: { id: "auth-1", email: "avery@example.com" }, personId: "p-1" };
  },
}));
const reached: unknown[] = [];
vi.mock("./join-links", () => ({
  createJoinLink: async (_a: unknown, input: unknown) => {
    reached.push(input);
    return { ok: true, link: {} };
  },
  revokeJoinLink: async (_a: unknown, id: string) => {
    reached.push(id);
    return { ok: true, message: "" };
  },
}));

import { createJoinLinkAction, revokeJoinLinkAction } from "./join-link-actions";
import { NO_DOMAIN_REFUSAL } from "./join-link-plan";

const good = { label: "January starters", employmentType: "full_time", allowedDomains: "Example.com", days: 7, cap: null };

beforeEach(() => {
  asked.length = 0;
  reached.length = 0;
  refused = false;
});

describe("createJoinLinkAction", () => {
  it("asks for access.manage, then hands the parsed input on", async () => {
    expect((await createJoinLinkAction(good)).ok).toBe(true);
    expect(asked).toEqual(["access.manage"]);
    expect(reached).toEqual([{ ...good, allowedDomains: ["example.com"] }]);
  });

  it("stops at the guard for someone who may not manage access", async () => {
    refused = true;
    await expect(createJoinLinkAction(good)).rejects.toThrow("refused");
    expect(reached).toEqual([]);
  });

  it.each([
    [{ ...good, label: "  " }, "Give the link a label."],
    [{ ...good, employmentType: "temp" }, undefined],
    [{ ...good, days: 31 }, "A link lasts 30 days at most."],
    [{ ...good, cap: 0 }, "Up to must be at least 1, or empty for no limit."],
    [{ ...good, cap: 10001 }, "Up to is 10,000 people at most."],
    [{ ...good, allowedDomains: "gmail.com" }, "gmail.com is a personal mailbox domain, so anyone could join. Use your company's own domain."],
    [{ ...good, allowedDomains: " " }, NO_DOMAIN_REFUSAL],
    ["not an object", undefined],
  ])("refuses %j without reaching the lib", async (raw, error) => {
    const res = await createJoinLinkAction(raw);
    expect(res.ok).toBe(false);
    if (error && !res.ok) expect(res.error).toBe(error);
    expect(reached).toEqual([]);
  });
});

describe("revokeJoinLinkAction", () => {
  it("asks for access.manage and refuses an id that is not a link's", async () => {
    expect(await revokeJoinLinkAction("l-1")).toEqual({ ok: false, error: "That link is not valid." });
    expect(asked).toEqual(["access.manage"]);
    expect(reached).toEqual([]);
  });

  it("revokes a link by its id", async () => {
    const id = "11111111-1111-4111-8111-111111111111";
    expect((await revokeJoinLinkAction(id)).ok).toBe(true);
    expect(reached).toEqual([id]);
  });
});
