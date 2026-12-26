import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { propertyMe } from ".";

const fetchMock = vi.fn();
const REDIRECT = "https://example.com/api/property/connected/";

beforeEach(() => {
  // A reply is read once, so each call gets its own.
  fetchMock.mockReset().mockImplementation(async () => new Response("{}"));
  vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv("PROPERTYME_CLIENT_ID", "cid");
  vi.stubEnv("PROPERTYME_CLIENT_SECRET", "sec");
  vi.stubEnv("PROPERTYME_REDIRECT_URI", REDIRECT);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("PropertyMe's login", () => {
  it("asks for read scopes and lasting access, with a code challenge", () => {
    const url = new URL(propertyMe.login.authorizeUrl("st", "challenge"));
    expect(url.origin + url.pathname).toBe("https://login.propertyme.com/connect/authorize");
    expect(url.searchParams.get("scope")).toBe("contact:read property:read activity:read offline_access");
    expect(url.searchParams.get("scope")).not.toMatch(/write/);
    expect(Object.fromEntries(url.searchParams)).toMatchObject({ client_id: "cid", state: "st", code_challenge: "challenge", code_challenge_method: "S256", redirect_uri: REDIRECT });
  });

  it("sends its secret in the header and never in the body, and the redirect only with a code", async () => {
    await propertyMe.login.postToken({ grant_type: "authorization_code", code: "c", code_verifier: "v" });
    await propertyMe.login.postToken({ grant_type: "refresh_token", refresh_token: "r" });
    const sent = fetchMock.mock.calls.map(([, init]) => ({ auth: (init.headers as Record<string, string>).Authorization, body: new URLSearchParams(init.body as string) }));
    expect(sent[0].auth).toBe(`Basic ${Buffer.from("cid:sec").toString("base64")}`);
    expect(Object.fromEntries(sent[0].body)).toEqual({ grant_type: "authorization_code", code: "c", code_verifier: "v", redirect_uri: REDIRECT });
    expect(Object.fromEntries(sent[1].body)).toEqual({ grant_type: "refresh_token", refresh_token: "r" });
  });
});

describe("what is read from PropertyMe", () => {
  it("reads archived units before the live list, so the sweep never calls one gone", () => {
    const order = propertyMe.specs.map((s) => s.resource);
    expect(order.indexOf("units_archived")).toBeLessThan(order.indexOf("units"));
  });

  it("asks for one record by its id, whatever the id holds", () => {
    expect(propertyMe.record.property_tasks("a/b")).toBe("/v1/tasks/a%2Fb");
    expect(propertyMe.record.property_jobs("j1")).toBe("/v2/jobtasks/j1");
    expect(propertyMe.record.property_inspections("i1")).toBe("/v1/inspections/i1");
  });
});
