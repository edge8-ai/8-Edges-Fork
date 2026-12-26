// The proxy (middleware.ts until Next 16, B.18.3) run with a real NextRequest,
// so a rename or a runtime move that changes what a visitor sees fails here:
// the pass-through when auth is not configured, the redirect to each surface's
// own login with the return path, and the surface header the shared Revenue
// screens build their links from, set in both cases.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { PRACTICE_COOKIE, practiceCookieValue } from "@/kernel/identity/practice-cookie";
import { SURFACE_HEADER } from "@/kernel/shell/surface-shared";

// Only the client factory is replaced, and only to answer who is signed in
// (nobody, unless a test says otherwise) and to record a sign-out; the rest of
// @supabase/ssr stays real, so a change in how the proxy uses it still reaches
// the real module.
type FakeUser = { id?: string; app_metadata?: Record<string, unknown>; user_metadata?: Record<string, unknown> } | null;
// An ordinary sign-in's token, with no OAuth client claim (MCP.1): whether
// anyone is signed in is still getUser's answer for it.
const getSession = vi.fn(async (): Promise<{ data: { session: { access_token: string } | null } }> => ({
  data: { session: { access_token: "h.eyJzdWIiOiJ1MSJ9.s" } },
}));
const getUser = vi.fn(async (): Promise<{ data: { user: FakeUser } }> => ({ data: { user: null } }));
const signOut = vi.fn(async () => ({ error: null }));
vi.mock("@supabase/ssr", async (importActual) => ({
  ...(await importActual<typeof import("@supabase/ssr")>()),
  createServerClient: vi.fn(() => ({ auth: { getUser, getSession, signOut } })),
}));

const ENV = ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"] as const;
const saved = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
afterEach(() => {
  for (const k of ENV) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});

async function run(pathAndQuery: string, init?: { method?: string; headers?: Record<string, string> }) {
  const { proxy } = await import("@/proxy");
  const request = new NextRequest(`https://www.example.com${pathAndQuery}`, init);
  const response = await proxy(request);
  return { request, response };
}

describe("proxy with auth not configured", () => {
  beforeEach(() => {
    for (const k of ENV) delete process.env[k];
  });

  it.each([
    ["/admin/revenue/deals", "admin"],
    ["/team/workboard", "team"],
    ["/portal/home", "admin"],
  ])("passes %s through and forwards the %s surface header", async (pathname, surface) => {
    const { request, response } = await run(pathname);
    expect(response.headers.get("location")).toBeNull();
    // NextResponse.next({ request }) forwards the modified request headers as
    // x-middleware-request-* on the response; that is how the page sees them.
    expect(response.headers.get("x-middleware-next")).toBe("1");
    expect(response.headers.get(`x-middleware-request-${SURFACE_HEADER}`)).toBe(surface);
    expect(request.headers.get(SURFACE_HEADER)).toBe(surface);
  });
});

describe("proxy with no signed-in user", () => {
  beforeEach(() => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "test-key";
    getUser.mockClear();
  });

  it.each([
    ["/admin/revenue/deals?range=90d", "/admin/login", "admin"],
    ["/team/workboard", "/team/login", "team"],
    ["/portal/requests/42", "/portal/login", "admin"],
  ])("redirects %s to %s with the return path, and sets the %s surface header", async (pathAndQuery, login, surface) => {
    const { request, response } = await run(pathAndQuery);
    expect(getUser).toHaveBeenCalledTimes(1);
    expect([307, 308]).toContain(response.status);
    const location = new URL(response.headers.get("location") ?? "");
    expect(location.pathname).toBe(login);
    expect(location.searchParams.get("redirect")).toBe(pathAndQuery);
    expect(request.headers.get(SURFACE_HEADER)).toBe(surface);
  });

  it("lets a session-less auth page through without asking for the user", async () => {
    const { response } = await run("/team/login");
    expect(getUser).not.toHaveBeenCalled();
    expect(response.headers.get("location")).toBeNull();
    expect(response.headers.get(`x-middleware-request-${SURFACE_HEADER}`)).toBe("team");
  });

  it("fails safe to the login page when the auth backend throws", async () => {
    getUser.mockRejectedValueOnce(new Error("auth down"));
    const { response } = await run("/admin/people");
    expect(new URL(response.headers.get("location") ?? "").pathname).toBe("/admin/login");
  });
});

// An account on a temporary password, issued when the instance cannot send
// email (kernel/identity/temporary-password.ts), reaches only its password
// page until it chooses one, and is signed out once the password expires unused.
describe("proxy with an account on a temporary password", () => {
  beforeEach(() => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "test-key";
    signOut.mockClear();
  });
  const user = (expiresAt: string) => ({ data: { user: { app_metadata: { must_change_password: true, temp_password_expires_at: expiresAt } } } });

  it.each([
    ["/team/workboard", "/team/change-password"],
    ["/admin/people", "/admin/reset-password"],
  ])("sends %s to %s until a password is chosen", async (path, page) => {
    getUser.mockResolvedValueOnce(user("2999-01-01T00:00:00Z"));
    const { response } = await run(path);
    const location = new URL(response.headers.get("location") ?? "");
    expect(location.pathname).toBe(page);
    expect(location.search).toBe("");
    expect(signOut).not.toHaveBeenCalled();
  });

  it("signs out an expired one and sends it to the login page", async () => {
    getUser.mockResolvedValueOnce(user("2000-01-01T00:00:00Z"));
    const { response } = await run("/team/workboard");
    const location = new URL(response.headers.get("location") ?? "");
    expect(location.pathname).toBe("/team/login");
    expect(location.searchParams.get("expired")).toBe("1");
    expect(signOut).toHaveBeenCalledTimes(1);
  });

  it("leaves the portal to its own layout gate", async () => {
    getUser.mockResolvedValueOnce(user("2999-01-01T00:00:00Z"));
    const { response } = await run("/portal/home");
    expect(response.headers.get("location")).toBeNull();
  });

  it("lets through an account whose only flag is in user_metadata, which the holder can write", async () => {
    getUser.mockResolvedValueOnce({ data: { user: { app_metadata: {}, user_metadata: { must_change_password: true, temp_password_expires_at: "2999-01-01T00:00:00Z" } } } });
    const { response } = await run("/team/workboard");
    expect(response.headers.get("location")).toBeNull();
  });

  it("lets an ordinary account through", async () => {
    getUser.mockResolvedValueOnce({ data: { user: { app_metadata: {}, user_metadata: {} } } });
    const { response } = await run("/team/workboard");
    expect(response.headers.get("location")).toBeNull();
    expect(response.headers.get("x-middleware-next")).toBe("1");
  });
});

describe("proxy with a connector's token in the session cookie (MCP.1)", () => {
  beforeEach(() => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "test-key";
  });

  it("treats it as signed out: an OAuth client's token is not a sign-in to the app", async () => {
    const claims = Buffer.from(JSON.stringify({ sub: "u1", client_id: "client-claude" })).toString("base64url");
    getUser.mockResolvedValueOnce({ data: { user: { app_metadata: {}, user_metadata: {} } } });
    getSession.mockResolvedValueOnce({ data: { session: { access_token: `h.${claims}.s` } } });
    const { response } = await run("/admin/people");
    expect(new URL(response.headers.get("location") ?? "").pathname).toBe("/admin/login");
  });
});

// The practice company's cookie (docs/engineering/practice-company.md): a practice form left open
// past the lapse time must still send it, so its change is refused and not run as real.
describe("proxy with a practice cookie", () => {
  const ANA = "11111111-1111-4111-8111-111111111111";
  const BEN = "22222222-2222-4222-8222-222222222222";
  const lapsed = () => practiceCookieValue(ANA, Date.now() - 1);
  const live = () => practiceCookieValue(ANA, Date.now() + 1000);
  const setCookie = (response: Response) => response.headers.getSetCookie().find((c) => c.startsWith(`${PRACTICE_COOKIE}=`));
  const send = async (path: string, value: string | null, dest: string, userId = ANA) => {
    getUser.mockResolvedValueOnce({ data: { user: { id: userId, app_metadata: {}, user_metadata: {} } } });
    const cookie: Record<string, string> = value === null ? {} : { cookie: `${PRACTICE_COOKIE}=${value}` };
    return (await run(path, { headers: { ...cookie, "sec-fetch-dest": dest } })).response;
  };
  beforeEach(() => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "test-key";
    getUser.mockReset();
    getUser.mockResolvedValue({ data: { user: null } });
  });

  it("sets nothing for a visitor without one", async () => {
    expect(setCookie(await send("/team/workboard", null, "document"))).toBeUndefined();
  });

  it("clears a lapsed one when a whole page loads, the login page included", async () => {
    expect(setCookie(await send("/team/workboard", lapsed(), "document"))).toMatch(/Max-Age=0/i);
    expect(setCookie(await send("/team/login", lapsed(), "document"))).toMatch(/Max-Age=0/i);
  });

  it("keeps a lapsed one when an open page refreshes itself or prefetches a link", async () => {
    expect(setCookie(await send("/team/workboard", lapsed(), "empty"))).toBeUndefined();
  });

  it("is kept going by the person it names, and by nobody else in the same browser", async () => {
    expect(setCookie(await send("/team/workboard", live(), "document"))).toContain(ANA);
    expect(setCookie(await send("/team/workboard", live(), "document", BEN))).toBeUndefined();
  });
});

describe("proxy config", () => {
  it("matches exactly the three authenticated surfaces", async () => {
    const { config } = await import("@/proxy");
    expect(config.matcher).toEqual(["/admin/:path*", "/team/:path*", "/portal/:path*"]);
  });
});
