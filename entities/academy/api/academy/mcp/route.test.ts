import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { connectTo, type TestClient } from "../../../lib/connector/__fixtures__/client";
import { COURSE_GUIDE } from "../../../lib/connector/guide";
import { kiteRepair } from "../../../lib/course/__fixtures__/courses";
import { findCourse } from "../../../lib/course/list";
import { GET as resource } from "./resource/route";
import { DELETE, GET, POST } from "./route";

const kept = vi.hoisted(() => ({ store: null as unknown as ReturnType<typeof import("../../../lib/course/rows-in-memory").memoryStore> }));
vi.mock("../../../content/courses", async () => {
  const { flyingAKite, kiteRepair } = await import("../../../lib/course/__fixtures__/courses");
  return { COURSE_FILES: [flyingAKite, kiteRepair] };
});
// The store is a database table and a bucket; these tests are about neither, so they keep both in memory.
vi.mock("../../../data/course-store", async () => {
  kept.store = (await import("../../../lib/course/rows-in-memory")).memoryStore();
  return kept.store.module;
});

const URL_ = "http://academy.test/api/academy/mcp";
const ADMIN = "00000000-0000-4000-8000-000000000001";

// Who a token names is the app's to say (kernel/identity/bearer.ts, with its own
// test). Here "Bearer good" is whoever `who.caller` is.
const who = vi.hoisted(() => ({ caller: null as unknown, down: false }));
vi.mock("@/kernel/identity/bearer", () => ({
  teamCallerFromBearer: async (header: string | null) => {
    if (who.down) throw new Error("auth server unreachable");
    return header === "Bearer good" ? who.caller : null;
  },
}));
const callerWho = (may: boolean) => ({ actor: { personId: ADMIN, name: "Sample Admin" }, access: { may: (permission: string) => may && permission === "academy.manage" }, clientId: "test-client" });
const sample = () => ({ ...structuredClone(kiteRepair), slug: "sample-course", title: "Sample Course" });

const connect = () => connectTo(POST, URL_);
const call = (client: TestClient, name: string, args?: Record<string, unknown>) => client.call(name, args);

beforeEach(() => {
  who.caller = callerWho(true);
  who.down = false;
  kept.store.reset();
});

describe("who gets in", () => {
  const post = (headers: Record<string, string> = {}) => POST(new Request(URL_, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: "{}" }));

  it("refuses a caller with no token, or one the app does not know, and says where to sign in", async () => {
    for (const refused of [await post(), await post({ authorization: "Bearer someone-else" })]) {
      expect(refused.status).toBe(401);
      expect(refused.headers.get("www-authenticate")).toBe('Bearer resource_metadata="http://academy.test/.well-known/oauth-protected-resource/api/academy/mcp"');
    }
  });

  it("refuses someone who may not manage the Academy", async () => {
    who.caller = callerWho(false);
    expect((await post({ authorization: "Bearer good" })).status).toBe(403);
  });

  it("says the sign-in could not be checked when it could not, instead of asking for another", async () => {
    who.down = true;
    const said = vi.spyOn(console, "error").mockImplementation(() => {});
    const answer = await post({ authorization: "Bearer good" });
    expect(answer.status).toBe(503);
    expect(answer.headers.get("www-authenticate")).toBeNull();
    said.mockRestore();
  });

  it("answers POST only", () => {
    for (const refused of [GET(), DELETE()]) {
      expect(refused.status).toBe(405);
      expect(refused.headers.get("allow")).toBe("POST");
    }
  });
});

describe("where the sign-in is", () => {
  const ask = () => resource(new Request("http://academy.test/api/academy/mcp/resource/"));
  beforeEach(() => vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://auth.academy.test/"));
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("names the connector, without a last slash, and the server that signs people in for it", async () => {
    // The issuer is the one the sign-in server gives itself, whatever address the app reaches it at.
    const asked: string[] = [];
    vi.stubGlobal("fetch", async (url: string) => (asked.push(url), Response.json({ issuer: "https://abc.supabase.test/auth/v1" })));
    const answer = await ask();
    expect(answer.status).toBe(200);
    expect(await answer.json()).toEqual({ resource: "http://academy.test/api/academy/mcp", authorization_servers: ["https://abc.supabase.test/auth/v1"], bearer_methods_supported: ["header"], scopes_supported: ["email", "profile"], resource_name: "Academy" });
    expect(asked).toEqual(["https://auth.academy.test/.well-known/oauth-authorization-server/auth/v1"]);
  });

  it("is pointed to at the address an MCP client looks at when it is not told one", async () => {
    const refused = await POST(new Request(URL_, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }));
    const pointer = /resource_metadata="([^"]+)"/.exec(refused.headers.get("www-authenticate") ?? "")?.[1];
    // RFC 9728: /.well-known/oauth-protected-resource, then the connector's own path. next.config.mjs serves the document there.
    expect(pointer).toBe("http://academy.test/.well-known/oauth-protected-resource/api/academy/mcp");
    expect(readFileSync(path.join(process.cwd(), "next.config.mjs"), "utf8")).toContain(`{ source: '${new URL(pointer!).pathname}', destination: '/api/academy/mcp/resource' }`);
  });

  it("is said to be unavailable when the sign-in server does not answer", async () => {
    vi.stubGlobal("fetch", async () => new Response("down", { status: 502 }));
    const said = vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await ask()).status).toBe(503);
    said.mockRestore();
  });
});

describe("the connector, through an MCP client", () => {
  it("offers its nine tools and says how to use them", async () => {
    const client = await connect();
    const tools = await client.tools();
    expect(tools.map((t) => t.name)).toEqual(["list_courses", "get_course_guide", "get_course", "save_draft", "change_draft", "voice_films", "review_draft", "discard_draft", "publish_draft"]);
    expect(tools.filter((t) => t.annotations.readOnlyHint).map((t) => t.name)).toEqual(["list_courses", "get_course_guide", "get_course", "review_draft"]);
    expect(tools.filter((t) => t.annotations.destructiveHint).map((t) => t.name)).toEqual(["discard_draft"]);
    expect(client.name).toBe("academy");
    expect(client.instructions).toContain("nothing goes into a course that the company did not say");
  });

  it("lists the courses, reads one, and hands out the guide", async () => {
    const client = await connect();
    const list = (await call(client, "list_courses")).json();
    expect(list.map((c: { slug: string }) => c.slug)).toEqual(["flying-a-kite", "kite-repair"]);
    expect(list[1].live).toContain("not published");
    const live = (await call(client, "get_course", { slug: "flying-a-kite" })).json();
    expect(live.course.modules).toHaveLength(4);
    expect((await call(client, "get_course", { slug: "kite-repair" })).isError).toBe(true);
    expect((await call(client, "get_course", { slug: "kite-repair", version: "draft" })).json().course.title).toBe("Kite Repair");
    expect((await call(client, "get_course_guide")).text).toBe(COURSE_GUIDE);
  });

  it("takes a course from draft to live only through publish_draft", async () => {
    const client = await connect();
    const bad = await call(client, "save_draft", { course: { ...sample(), modules: [] } });
    expect(bad.isError).toBe(true);
    expect(bad.json()).toMatchObject({ saved: false });

    const saved = (await call(client, "save_draft", { course: sample() })).json();
    expect(saved).toMatchObject({ saved: true, slug: "sample-course", lookThrough: "http://academy.test/team/academy/sample-course/?draft=1" });
    expect(await findCourse("sample-course", false)).toBeUndefined();

    const changed = (await call(client, "change_draft", { slug: "sample-course", changes: [{ part: "details", value: { line: "One line, changed." } }] })).json();
    expect(changed.saved).toBe(true);
    expect((await call(client, "change_draft", { slug: "sample-course", changes: [{ part: "module", value: null }] })).isError).toBe(true);

    const review = (await call(client, "review_draft", { slug: "sample-course" })).json();
    expect(review.whatPublishingWouldChange[0]).toContain("A new course");

    const published = (await call(client, "publish_draft", { slug: "sample-course" })).json();
    expect(published).toMatchObject({ published: true, version: 1, liveAt: "http://academy.test/team/academy/sample-course/" });
    expect((await findCourse("sample-course", false))?.line).toBe("One line, changed.");
    expect((await call(client, "review_draft", { slug: "sample-course" })).isError).toBe(true);
  });

  it("throws a draft away when asked", async () => {
    const client = await connect();
    await call(client, "save_draft", { course: sample() });
    expect((await call(client, "discard_draft", { slug: "sample-course" })).json()).toEqual({ discarded: true, slug: "sample-course" });
    expect((await call(client, "discard_draft", { slug: "sample-course" })).isError).toBe(true);
  });
});

describe("the guide", () => {
  it("names every kind of step a course may have", () => {
    for (const type of ["watch", "read", "quiz", "checklist", "learned"]) expect(COURSE_GUIDE).toContain(`"type": "${type}"`);
  });
});
