import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { builderFor, calls, resetFake, script } from "@/kernel/data/testing/fake-company-os";

vi.mock("@/kernel/data/supabase", () => ({ companyOsUntyped: { from: (table: string) => builderFor(table) } }));

import type { TokenGrant } from "@/entities/property/lib/source";
import { connect, connectionOf, disconnect, isConfigured, runLogin } from "./login";

const postToken = vi.fn<(grant: TokenGrant) => Promise<{ status: number; body: string }>>();
const source = { id: "sample", name: "Sample", login: { variables: ["SAMPLE_ID", "SAMPLE_SECRET"], scope: "read", authorizeUrl: () => "", postToken } };
const answer = (body: Record<string, unknown>, status = 200) => ({ status, body: JSON.stringify(body) });
const inAnHour = () => new Date(Date.now() + 3_600_000).toISOString();
const row = (over: Record<string, unknown> = {}) => ({ access_token: "a-old", refresh_token: "r-old", access_token_expires_at: new Date(Date.now() - 1000).toISOString(), ...over });

beforeEach(() => {
  resetFake();
  postToken.mockReset();
  vi.stubEnv("SAMPLE_ID", "id");
  vi.stubEnv("SAMPLE_SECRET", "secret");
});
afterEach(() => vi.unstubAllEnvs());

describe("connecting", () => {
  it("is set up only when every variable is", () => {
    expect(isConfigured(source)).toBe(true);
    vi.stubEnv("SAMPLE_SECRET", "");
    expect(isConfigured(source)).toBe(false);
  });

  it("keeps the tokens the code was exchanged for, and who connected it", async () => {
    postToken.mockResolvedValue(answer({ access_token: "a1", refresh_token: "r1", expires_in: 3600, scope: "read-more" }));
    script("property_connections", { data: null });
    expect(await connect(source, "code", "verifier", "p1")).toEqual({ ok: true });
    expect(postToken).toHaveBeenCalledExactlyOnceWith({ grant_type: "authorization_code", code: "code", code_verifier: "verifier" });
    expect(calls[0].payloads[0]).toMatchObject({ system: "sample", access_token: "a1", refresh_token: "r1", scope: "read-more", connected_by: "p1" });
    expect(calls[0].options[0]).toEqual({ onConflict: "system" });
  });

  it("refuses an answer that would stop the sync within the hour, and writes nothing", async () => {
    postToken.mockResolvedValueOnce(answer({ access_token: "a1", expires_in: 3600 })).mockResolvedValueOnce(answer({ refresh_token: "r1" })).mockResolvedValueOnce(answer({ error: "invalid_grant" }, 400));
    for (let i = 0; i < 3; i++) expect(await connect(source, "code", "verifier", "p1")).toMatchObject({ ok: false });
    expect(calls).toEqual([]);
  });

  it("says so when the system does not answer or the row is not saved, without the reason's own words", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    postToken.mockRejectedValueOnce(new Error("socket hang up")).mockResolvedValueOnce(answer({ access_token: "a1", refresh_token: "r1" }));
    script("property_connections", { error: { message: "permission denied" } });
    expect(await connect(source, "code", "verifier", "p1")).toEqual({ ok: false, error: "Sample did not answer. Please try again." });
    expect(await connect(source, "code", "verifier", "p1")).toEqual({ ok: false, error: "The connection was not saved. Please try again." });
    log.mockRestore();
  });

  it("tells who connected it, and never reads a token to do it", async () => {
    script("property_connections", { data: [{ connected_by: "p1", connected_at: "2026-10-13T02:00:00Z", scope: "read", last_refreshed_at: null }] }, { data: [] });
    expect(await connectionOf(source)).toEqual({ connectedBy: "p1", connectedAt: "2026-10-13T02:00:00Z", scope: "read", lastRefreshedAt: null });
    expect(calls[0].columns).not.toMatch(/token/);
    expect(await connectionOf(source)).toBeNull();
  });

  it("raises when the connection cannot be read, rather than calling it not connected", async () => {
    script("property_connections", { error: { message: "timeout" } });
    await expect(connectionOf(source)).rejects.toThrow("timeout");
  });

  it("disconnects by deleting only our row, never calling the system", async () => {
    script("property_connections", { data: [{ system: "sample" }] }, { data: [] }, { error: { message: "permission denied" } });
    expect(await disconnect(source)).toBe(true);
    expect(calls[0].ops).toContain("delete");
    expect(calls[0].filters).toEqual([["eq", "system", "sample"]]);
    expect(await disconnect(source)).toBe(false);
    await expect(disconnect(source)).rejects.toThrow("permission denied");
    expect(postToken).not.toHaveBeenCalled();
  });
});

describe("a run's login", () => {
  it("uses a fresh token without refreshing, and reads it once", async () => {
    script("property_connections", { data: [row({ access_token_expires_at: inAnHour() })] });
    const login = runLogin(source, null);
    expect(await login.token({ force: false })).toBe("a-old");
    expect(await login.token({ force: false })).toBe("a-old");
    expect(calls).toHaveLength(1);
    expect(postToken).not.toHaveBeenCalled();
  });

  it("refreshes an expiring token and writes it only over the token it spent", async () => {
    script("property_connections", { data: [row()] }, { data: [{ system: "sample" }] });
    postToken.mockResolvedValue(answer({ access_token: "a-new", refresh_token: "r-new", expires_in: 3600 }));
    expect(await runLogin(source, null).token({ force: false })).toBe("a-new");
    expect(calls[1].payloads[0]).toMatchObject({ access_token: "a-new", refresh_token: "r-new" });
    expect(calls[1].filters).toContainEqual(["eq", "refresh_token", "r-old"]);
  });

  it("keeps the refresh token it sent when the system does not rotate it", async () => {
    script("property_connections", { data: [row()] }, { data: [{ system: "sample" }] });
    postToken.mockResolvedValue(answer({ access_token: "a-new", expires_in: 3600 }));
    await runLogin(source, null).token({ force: false });
    expect(calls[1].payloads[0]).toMatchObject({ refresh_token: "r-old" });
  });

  it("uses the winner's token when another run rotated first", async () => {
    script("property_connections", { data: [row()] }, { data: [] }, { data: [row({ access_token: "a-winner", refresh_token: "r-winner", access_token_expires_at: inAnHour() })] });
    postToken.mockResolvedValue(answer({ access_token: "a-mine", refresh_token: "r-mine", expires_in: 3600 }));
    expect(await runLogin(source, null).token({ force: false })).toBe("a-winner");
  });

  it("refreshes a fresh token the system has just refused", async () => {
    const stored = row({ access_token_expires_at: inAnHour() });
    script("property_connections", { data: [stored] }, { data: [stored] }, { data: [{ system: "sample" }] });
    postToken.mockResolvedValue(answer({ access_token: "a-new", refresh_token: "r-new", expires_in: 3600 }));
    const login = runLogin(source, null);
    expect(await login.token({ force: false })).toBe("a-old");
    expect(await login.token({ force: true })).toBe("a-new");
  });

  it("takes a token another reader has refreshed since, without spending a second one", async () => {
    script("property_connections", { data: [row({ access_token_expires_at: inAnHour() })] }, { data: [row({ access_token: "a-other", refresh_token: "r-other", access_token_expires_at: inAnHour() })] });
    const login = runLogin(source, null);
    await login.token({ force: false });
    expect(await login.token({ force: true })).toBe("a-other");
    expect(postToken).not.toHaveBeenCalled();
  });

  it("asks once when the login is refused, and carries what failed for the next run", async () => {
    script("property_connections", { data: [row()] }, { data: [row()] });
    postToken.mockResolvedValue(answer({ error: "invalid_grant" }, 400));
    const login = runLogin(source, null);
    await expect(login.token({ force: false })).rejects.toThrow("login failed");
    await expect(login.token({ force: true })).rejects.toThrow("login failed");
    expect(postToken).toHaveBeenCalledTimes(1);
    const failure = login.failed()?.failure ?? null;
    expect(failure).toMatchObject({ refused: true });
    // The next run, with the same token still stored, does not ask at all.
    await expect(runLogin(source, failure).token({ force: false })).rejects.toThrow("not asking again");
    expect(postToken).toHaveBeenCalledTimes(1);
  });

  it("raises when nobody has connected it", async () => {
    script("property_connections", { data: [] });
    await expect(runLogin(source, null).token({ force: false })).rejects.toThrow("Sample is not connected");
  });
});
