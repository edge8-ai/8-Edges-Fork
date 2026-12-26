import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LoginFailed, sharedAccessToken, type Exchange, type LoginFailure, type LoginStore, type StoredLogin } from "./shared-login";

const now = new Date("2030-05-21T01:00:00Z");
const after = (minutes: number) => new Date(now.getTime() + minutes * 60_000).toISOString();

/** One stored row, with the provider's answer and what another reader does while it is being asked. */
function setup(row: StoredLogin | null, answer: Awaited<ReturnType<Exchange>> | Error, meanwhile?: StoredLogin) {
  let stored = row;
  const store: LoginStore = {
    load: vi.fn(async () => stored),
    swap: vi.fn(async (spent, rotation) => {
      if (!stored || stored.refreshToken !== spent) return false;
      stored = { refreshToken: rotation.refreshToken ?? stored.refreshToken, accessToken: rotation.accessToken, accessTokenExpiresAt: rotation.accessTokenExpiresAt };
      return true;
    }),
  };
  const exchange = vi.fn<Exchange>(async () => {
    if (meanwhile) stored = meanwhile;
    if (answer instanceof Error) throw answer;
    return answer;
  });
  const login = (failedBefore: LoginFailure | null = null) => sharedAccessToken("Books", { store, exchange, now, failedBefore });
  return { login, exchange, store, stored: () => stored };
}

const spent: StoredLogin = { refreshToken: "refresh-1", accessToken: "access-1", accessTokenExpiresAt: after(2) };
const granted = { status: 200, body: JSON.stringify({ access_token: "access-2", refresh_token: "refresh-2", expires_in: 3600 }) };

const failureOf = (login: Promise<unknown>) => login.then(() => { throw new Error("expected a failed login"); }, (err: unknown) => err as LoginFailed);

beforeEach(() => { vi.useFakeTimers({ now }); });
afterEach(() => { vi.useRealTimers(); });

describe("sharedAccessToken", () => {
  it("reuses the stored access token while it is fresh, and asks nobody", async () => {
    const t = setup({ ...spent, accessTokenExpiresAt: after(30) }, granted);
    expect(await t.login()).toEqual({ token: "access-1", how: "reused" });
    expect(t.exchange).not.toHaveBeenCalled();
  });

  it("logs in once when the token is about to expire, and stores the rotation", async () => {
    const t = setup(spent, granted);
    expect(await t.login()).toEqual({ token: "access-2", how: "refreshed" });
    expect(t.exchange.mock.calls).toEqual([["refresh-1"]]);
    expect(t.stored()).toEqual({ refreshToken: "refresh-2", accessToken: "access-2", accessTokenExpiresAt: after(60) });
  });

  it("stamps the expiry from when the provider answered, not when the run started", async () => {
    const t = setup(spent, granted);
    vi.setSystemTime(new Date(after(5)));
    await t.login();
    expect(t.stored()?.accessTokenExpiresAt).toBe(after(65));
  });

  it("on losing the swap keeps the winner's token", async () => {
    const winner = { refreshToken: "refresh-w", accessToken: "access-w", accessTokenExpiresAt: after(60) };
    const t = setup(spent, granted, winner);
    expect(await t.login()).toEqual({ token: "access-w", how: "winner's" });
    expect(t.stored()).toEqual(winner);
  });

  it("ends the run when the winner's token is not usable, without a second exchange", async () => {
    const t = setup(spent, granted, { refreshToken: "refresh-w", accessToken: null, accessTokenExpiresAt: null });
    await expect(t.login()).rejects.toThrow(/lost the Books token rotation/);
    expect(t.exchange).toHaveBeenCalledTimes(1);
  });

  it.each([400, 401])("ends the run on a %i, and never sends that token again", async (status) => {
    const t = setup(spent, { status, body: "invalid_grant" });
    const first = await failureOf(t.login());
    expect(first).toBeInstanceOf(LoginFailed);
    expect(first).toMatchObject({ exchanged: true, failure: { refused: true } });
    expect(first.message).not.toContain("refresh-1");
    expect(first.failure?.fingerprint).not.toContain("refresh");

    const later = await failureOf(t.login({ ...first.failure!, at: after(-600) }));
    expect(later).toMatchObject({ exchanged: false, failure: { refused: true, at: after(-600) } });
    expect(t.exchange).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["a 503", { status: 503, body: "down" }],
    ["a dropped connection", new Error("ECONNRESET")],
    ["an answer with no token", { status: 200, body: "{}" }],
  ])("waits half an hour after %s, then tries once more", async (_name, answer) => {
    const t = setup(spent, answer);
    const first = await failureOf(t.login());
    expect(first).toMatchObject({ exchanged: true, failure: { refused: false } });

    expect(await failureOf(t.login({ ...first.failure!, at: after(-29) }))).toMatchObject({ exchanged: false });
    expect(await failureOf(t.login({ ...first.failure!, at: after(-31) }))).toMatchObject({ exchanged: true });
  });

  it("logs in again as soon as the token has changed", async () => {
    const refused = await failureOf(setup(spent, { status: 400, body: "" }).login());
    const t = setup({ ...spent, refreshToken: "refresh-new" }, granted);
    expect(await t.login(refused.failure)).toMatchObject({ how: "refreshed" });
  });

  it("keeps the refresh token when the provider did not rotate it", async () => {
    const t = setup(spent, { status: 200, body: JSON.stringify({ access_token: "access-2", expires_in: 3600 }) });
    await t.login();
    expect(t.stored()?.refreshToken).toBe("refresh-1");
  });

  it("says it is not connected, and asks nobody, when there is no row or no token", async () => {
    for (const row of [null, { refreshToken: null, accessToken: null, accessTokenExpiresAt: null }]) {
      const t = setup(row, granted);
      expect(await failureOf(t.login())).toMatchObject({ failure: null, exchanged: false });
      expect(t.exchange).not.toHaveBeenCalled();
    }
  });
});
