import { afterEach, describe, expect, it, vi } from "vitest";
import {
  nextOfficeMidnight,
  practiceCookieValue,
  practiceLapsesAt,
  PracticeRefusal,
  readPracticeCookie,
  refuseOutsideRealWorld,
  registerWorldResolver,
  WORLD_HEADER,
  type World,
} from "./practice-shared";

// The practice company's door (docs/engineering/practice-company.md, "How a request finds
// its world"): what the one database client, the senders and the clients of
// other systems do in each world.

const { heldBack } = await import("@/kernel/audit/run-context");
const { embeddedRelations, worldAwareFetch, worldRequest } = await import("@/kernel/data/world-fetch");
const { decideWorld } = await import("./practice");
type WorldFacts = Parameters<typeof decideWorld>[0];

const sent: { url: URL; headers: Headers; method: string }[] = [];
vi.stubGlobal(
  "fetch",
  vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    sent.push({ url: new URL(String(input)), headers: new Headers(init?.headers), method: (init?.method ?? "GET").toUpperCase() });
    return new Response("[]", { status: 200 });
  }),
);

// The resolver kernel/identity/practice.ts registers at import is replaced per test.
afterEach(() => {
  registerWorldResolver(undefined);
  sent.length = 0;
});
const inWorld = (world: World) => registerWorldResolver(async () => world);
const BASE = "https://db.example.test";
const OS = { "Accept-Profile": "company_os" };
const OS_WRITE = { "Content-Profile": "company_os" };
const params = (u: URL) => [...u.searchParams.entries()];

describe("the cookie", () => {
  const user = "11111111-1111-4111-8111-111111111111";

  it("reads back what it wrote, and nothing else", () => {
    expect(readPracticeCookie(practiceCookieValue(user, 1900000000000))).toEqual({ userId: user, lapsesAt: 1900000000000 });
    for (const bad of [undefined, null, "", "practice", `v2.${user}.1900000000000`, `v1.${user}.19000`, `v1.someone.1900000000000`]) {
      expect(readPracticeCookie(bad)).toBeNull();
    }
  });

  it("lapses at midnight at the office, whatever the idle time says", () => {
    // 23:00 at the office on 2 May 2030 is 16:00 UTC; its midnight is 17:00 UTC.
    const elevenPm = Date.UTC(2030, 4, 2, 16, 0);
    expect(nextOfficeMidnight(elevenPm)).toBe(Date.UTC(2030, 4, 2, 17, 0));
    expect(practiceLapsesAt(elevenPm)).toBe(Date.UTC(2030, 4, 2, 17, 0));
  });

  it("lapses after the idle time earlier in the day", () => {
    // 10:00 at the office is 03:00 UTC.
    const tenAm = Date.UTC(2030, 4, 2, 3, 0);
    expect(practiceLapsesAt(tenAm)).toBe(tenAm + 120 * 60 * 1000);
    expect(nextOfficeMidnight(tenAm)).toBe(Date.UTC(2030, 4, 2, 17, 0));
  });
});

describe("deciding the world", () => {
  const user = "11111111-1111-4111-8111-111111111111";
  const now = Date.UTC(2030, 4, 2, 2, 0);
  const cookie = practiceCookieValue(user, now + 60_000);
  const base = { cookie, now, isAction: false, userId: user, mayEnter: true, asSomeoneElse: false };

  it("is real without the cookie, whatever else holds", () => {
    expect(decideWorld({ ...base, cookie: undefined })).toBe("real");
    expect(decideWorld({ ...base, cookie: undefined, isAction: true, asSomeoneElse: true })).toBe("real");
  });

  it("is practice with a live cookie of the signed-in person who holds practice.enter", () => {
    expect(decideWorld(base)).toBe("practice");
    expect(decideWorld({ ...base, isAction: true })).toBe("practice");
  });

  it("leaves a page real but refuses a change when the cookie can't put the request in practice", () => {
    const cases: Partial<WorldFacts>[] = [
      { cookie: practiceCookieValue(user, now - 1) }, // lapsed
      { cookie: "garbage" },
      { userId: "22222222-2222-4222-8222-222222222222" }, // another person's
      { userId: null }, // nobody signed in
      { mayEnter: false }, // practice.enter taken away
    ];
    for (const c of cases) {
      expect(decideWorld({ ...base, ...c })).toBe("real");
      expect(decideWorld({ ...base, ...c, isAction: true })).toBe("refused");
    }
  });

  it("refuses practice beside a view as someone else", () => {
    expect(decideWorld({ ...base, asSomeoneElse: true })).toBe("refused");
  });
});

describe("the database client in the real world", () => {
  it("limits a flagged table to real rows on a read, a count, an update and a delete", async () => {
    inWorld("real");
    await worldAwareFetch(`${BASE}/rest/v1/replenishment_runs?select=id&status=eq.sent`, { headers: OS });
    await worldAwareFetch(`${BASE}/rest/v1/replenishment_jobs?select=id`, { method: "HEAD", headers: OS });
    await worldAwareFetch(`${BASE}/rest/v1/replenishment_jobs?id=eq.1`, { method: "PATCH", headers: OS_WRITE });
    await worldAwareFetch(`${BASE}/rest/v1/replenishment_profiles?id=eq.1`, { method: "DELETE", headers: OS_WRITE });
    expect(sent.map((s) => s.url.searchParams.get("is_practice"))).toEqual(["eq.false", "eq.false", "eq.false", "eq.false"]);
    expect(params(sent[0].url)).toEqual([["select", "id"], ["status", "eq.sent"], ["is_practice", "eq.false"]]);
    expect(sent.every((s) => !s.headers.has(WORLD_HEADER))).toBe(true);
  });

  it("leaves an insert or upsert to the column's default, and the database's check", async () => {
    inWorld("real");
    await worldAwareFetch(`${BASE}/rest/v1/replenishment_runs?on_conflict=id`, { method: "POST", headers: OS_WRITE });
    expect(sent[0].url.searchParams.has("is_practice")).toBe(false);
  });

  it("sends everything else exactly as before", async () => {
    inWorld("real");
    const urls = [`${BASE}/rest/v1/tasks?select=id`, `${BASE}/rest/v1/invoices?select=*`, `${BASE}/rest/v1/rpc/claim_run`, `${BASE}/storage/v1/object/claims/a.pdf`];
    for (const u of urls) await worldAwareFetch(u, { headers: OS });
    // replenishment_runs in another schema is not the flagged table.
    await worldAwareFetch(`${BASE}/rest/v1/replenishment_runs?select=id`, { headers: { "Accept-Profile": "htt" } });
    expect(sent.map((s) => s.url.href)).toEqual([...urls, `${BASE}/rest/v1/replenishment_runs?select=id`]);
  });

  it("limits a flagged table embedded in a select, under its alias", async () => {
    inWorld("real");
    await worldAwareFetch(`${BASE}/rest/v1/orders?select=${encodeURIComponent("id, run:replenishment_runs!inner(id, replenishment_jobs(id)), tasks(id)")}`, { headers: OS });
    expect(sent[0].url.searchParams.get("run.is_practice")).toBe("eq.false");
    expect(sent[0].url.searchParams.get("run.replenishment_jobs.is_practice")).toBe("eq.false");
    expect(sent[0].url.searchParams.has("tasks.is_practice")).toBe(false);
    expect(sent[0].url.searchParams.has("is_practice")).toBe(false);
  });
});

describe("the database client in the practice world", () => {
  it("sends the world and limits a flagged table to practice rows", async () => {
    inWorld("practice");
    await worldAwareFetch(`${BASE}/rest/v1/replenishment_profiles?select=id`, { headers: OS });
    await worldAwareFetch(`${BASE}/rest/v1/invoices?select=*`, { headers: OS });
    expect(sent[0].url.searchParams.get("is_practice")).toBe("eq.true");
    expect(sent.map((s) => s.headers.get(WORLD_HEADER))).toEqual(["practice", "practice"]);
  });

  it("writes a flagged table, and reads a shared one", async () => {
    inWorld("practice");
    await worldAwareFetch(`${BASE}/rest/v1/replenishment_runs`, { method: "POST", headers: OS_WRITE });
    await worldAwareFetch(`${BASE}/rest/v1/replenishment_jobs?id=eq.1`, { method: "PATCH", headers: OS_WRITE });
    await worldAwareFetch(`${BASE}/rest/v1/people?select=id`, { headers: OS });
    expect(sent).toHaveLength(3);
  });

  it.each([
    ["a write to a shared table", `${BASE}/rest/v1/tasks?id=eq.1`, "PATCH", OS_WRITE, "shared-table"],
    ["an insert into a shared table", `${BASE}/rest/v1/routine_runs`, "POST", OS_WRITE, "shared-table"],
    ["a read of another schema", `${BASE}/rest/v1/repos?select=id`, "GET", { "Accept-Profile": "htt" }, "schema"],
    ["a read with no schema", `${BASE}/rest/v1/anything?select=id`, "GET", {}, "schema"],
    ["a function off the list", `${BASE}/rest/v1/rpc/claim_run`, "POST", OS_WRITE, "function"],
    ["a function that writes", `${BASE}/rest/v1/rpc/move_card`, "POST", OS_WRITE, "function"],
    ["a file upload", `${BASE}/storage/v1/object/claims/a.pdf`, "POST", {}, "file"],
    ["a login change", `${BASE}/auth/v1/admin/users/1`, "PUT", {}, "login"],
  ])("refuses %s before it is sent, at once and as a 403 naming the refusal", async (_what, url, method, headers, kind) => {
    inWorld("practice");
    const res = await worldAwareFetch(url, { method, headers });
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: `practice-refusal:${kind}` });
    expect(sent).toHaveLength(0);
  });

  it("hands a refused read back as an error without postgrest-js retrying it", async () => {
    inWorld("practice");
    const { createClient } = await import("@supabase/supabase-js");
    const client = createClient(BASE, "k", { auth: { persistSession: false }, global: { fetch: worldAwareFetch } });
    const started = Date.now();
    const { error } = await client.schema("htt").from("repos").select("id");
    expect(error?.code).toBe("practice-refusal:schema");
    expect(Date.now() - started).toBeLessThan(500);
    expect(sent).toHaveLength(0);
  });

  it("lets a function on the read-only list through", async () => {
    inWorld("practice");
    await worldAwareFetch(`${BASE}/rest/v1/rpc/search_people`, { method: "POST", headers: OS_WRITE });
    expect(sent[0].headers.get(WORLD_HEADER)).toBe("practice");
  });
});

describe("a refused world", () => {
  it("sends nothing at all, not even a read", async () => {
    inWorld("refused");
    const res = await worldAwareFetch(`${BASE}/rest/v1/people?select=id`, { headers: OS });
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: "practice-refusal:lapsed" });
    expect(sent).toHaveLength(0);
  });
});

describe("outside a live request", () => {
  it("is real with no resolver and no request, as a cron or the sync is", async () => {
    await worldAwareFetch(`${BASE}/rest/v1/replenishment_runs?select=id`, { headers: OS });
    expect(sent[0].url.searchParams.get("is_practice")).toBe("eq.false");
  });
});

describe("the senders", () => {
  it("hold back in the practice world and a refused one, and send in the real one", async () => {
    inWorld("practice");
    expect(await heldBack("email", "a statement")).toBe(true);
    inWorld("refused");
    expect(await heldBack("lark", "a post")).toBe(true);
    inWorld("real");
    expect(await heldBack("telegram", "a message")).toBe(false);
  });
});

describe("the clients of other systems", () => {
  it("throw before any network call outside the real world", async () => {
    inWorld("practice");
    await expect(refuseOutsideRealWorld("QuickBooks")).rejects.toMatchObject({ kind: "outside-system" });
    inWorld("refused");
    await expect(refuseOutsideRealWorld("QuickBooks")).rejects.toBeInstanceOf(PracticeRefusal);
    inWorld("real");
    await expect(refuseOutsideRealWorld("QuickBooks")).resolves.toBeUndefined();
  });
});

describe("reading a select", () => {
  it("finds every embedded relation, its alias and its nesting", () => {
    expect(embeddedRelations("id, a:replenishment_runs!fk(id, b:replenishment_jobs(*)), ...replenishment_jobs(id), count(), tasks!inner(id)")).toEqual([
      { path: ["a"], table: "replenishment_runs" },
      { path: ["a", "b"], table: "replenishment_jobs" },
      { path: ["replenishment_jobs"], table: "replenishment_jobs" },
      { path: ["count"], table: "count" },
      { path: ["tasks"], table: "tasks" },
    ]);
    expect(embeddedRelations("id, address")).toEqual([]);
  });

  it("is applied by worldRequest without touching another schema", () => {
    const { url, changed } = worldRequest(new URL(`${BASE}/rest/v1/people?select=x:replenishment_runs(id)`), "GET", new Headers({ "Accept-Profile": "public" }), "real");
    expect(changed).toBe(false);
    expect(url.searchParams.has("x.is_practice")).toBe(false);
  });
});
