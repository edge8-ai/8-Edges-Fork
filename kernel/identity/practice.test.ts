import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { practiceCookieValue, practiceLapsesAt } from "./practice-cookie";

// The practice world's resolver (kernel/identity/practice.ts): what it reads to decide, and what it must never
// read. Asking the per-render getAccess() here hung every request
// carrying the practice cookie, because the layout's own getAccess() waits on this world through the data client.

const { resolveWorld } = await import("./practice");

const USER = "11111111-1111-4111-8111-111111111111";
const PERSON = "22222222-2222-4222-8222-222222222222";
const cookieOf = (lapsesAt = practiceLapsesAt(Date.now())) => practiceCookieValue(USER, lapsesAt);
const store = (cookies: Record<string, string>, action = false, contentType: string | null = null) => ({
  cookies: { get: (n: string) => (n in cookies ? { value: cookies[n] } : undefined) },
  headers: { get: (n: string) => (n === "next-action" && action ? "abc" : n === "content-type" ? contentType : null) },
});
const reads = (o: { user?: string | null; person?: string | null; holders?: string[] } = {}) => ({
  sessionUserId: async () => (o.user === undefined ? USER : o.user),
  personIdOf: async () => (o.person === undefined ? PERSON : o.person),
  holdersOfEnter: async () => o.holders ?? [PERSON],
});

describe("resolveWorld", () => {
  it("is real without the cookie, reading nothing", async () => {
    const never = { sessionUserId: () => new Promise<null>(() => {}), personIdOf: () => new Promise<null>(() => {}), holdersOfEnter: () => new Promise<string[]>(() => {}) };
    expect(await resolveWorld(store({}), never)).toBe("real");
  });

  it("is practice for the signed-in person whose cookie it is, holding practice.enter through a role", async () => {
    expect(await resolveWorld(store({ practice_world: cookieOf() }), reads())).toBe("practice");
  });

  it("leaves a page real, and refuses a change, when the person no longer holds practice.enter", async () => {
    expect(await resolveWorld(store({ practice_world: cookieOf() }), reads({ holders: [] }))).toBe("real");
    expect(await resolveWorld(store({ practice_world: cookieOf() }, true), reads({ holders: [] }))).toBe("refused");
  });

  it("refuses a request to an API route that carries a body once the session lapsed, and leaves a read real", async () => {
    const lapsed = { practice_world: cookieOf(Date.now() - 1) };
    expect(await resolveWorld(store(lapsed, false, "application/json"), reads())).toBe("refused");
    expect(await resolveWorld(store(lapsed), reads())).toBe("real");
    expect(await resolveWorld(store({}, false, "application/json"), reads())).toBe("real");
  });

  it("refuses beside a view as someone else, which carries the assume cookie", async () => {
    expect(await resolveWorld(store({ practice_world: cookieOf(), team_assume: "s-1" }), reads())).toBe("refused");
  });

  it("refuses when a read fails, never falling back to real", async () => {
    const failing = { ...reads(), holdersOfEnter: async () => { throw new Error("down"); } };
    const quiet = console.error;
    console.error = () => {};
    try {
      expect(await resolveWorld(store({ practice_world: cookieOf() }), failing)).toBe("refused");
    } finally {
      console.error = quiet;
    }
  });
});

describe("what the resolver must never ask", () => {
  const src = readFileSync(join(process.cwd(), "kernel/identity/practice.ts"), "utf8").replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g, "");

  it("never asks the per-render access answer, which waits on the world", () => {
    expect(src).not.toMatch(/access-request|getAccess\s*\(/);
  });
});
