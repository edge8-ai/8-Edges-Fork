import { beforeEach, describe, expect, it, vi } from "vitest";
import { parseKeepingTimestamps, propertyMeReader } from "./client";

const token = vi.fn<(opts: { force: boolean }) => Promise<string>>();
const get = propertyMeReader(token);
const fetchMock = vi.fn();
vi.stubGlobal("fetch", fetchMock);

const ok = (body: string, status = 200, headers: Record<string, string> = {}) => new Response(body, { status, headers });
const far = () => Date.now() + 60_000;

beforeEach(() => {
  fetchMock.mockReset();
  token.mockReset();
  token.mockResolvedValue("a1");
  vi.useRealTimers();
});

describe("parseKeepingTimestamps", () => {
  it("keeps an int64 Timestamp exactly and leaves other numbers alone", () => {
    const v = parseKeepingTimestamps('[{"Id":"x","Timestamp":9007199254740993,"RentAmount":610.5,"Notes":"\\"Timestamp\\":1"}]') as Record<string, unknown>[];
    expect(v[0]).toEqual({ Id: "x", Timestamp: "9007199254740993", RentAmount: 610.5, Notes: '"Timestamp":1' });
  });
});

describe("reading PropertyMe", () => {
  it("says why there is no token, and never fetches", async () => {
    token.mockRejectedValue(new Error("PropertyMe is not connected"));
    expect(await get("/v1/members", {}, { deadline: far() })).toEqual({ ok: false, error: "PropertyMe is not connected", retryable: false });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("sends the bearer and the query, and parses the list", async () => {
    fetchMock.mockResolvedValue(ok('[{"Id":"c1","Timestamp":12}]'));
    const r = await get("/v1/contacts", { Timestamp: "0", IncludeArchived: true }, { deadline: far() });
    expect(r).toMatchObject({ ok: true, data: [{ Id: "c1", Timestamp: "12" }] });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://app.propertyme.com/api/v1/contacts?Timestamp=0&IncludeArchived=true");
    expect(init.headers.Authorization).toBe("Bearer a1");
  });

  it("refreshes once on a 401 and retries once", async () => {
    token.mockResolvedValueOnce("old").mockResolvedValueOnce("new");
    fetchMock.mockResolvedValueOnce(ok("", 401)).mockResolvedValueOnce(ok("[]"));
    expect(await get("/v1/lots", { Timestamp: "0" }, { deadline: far() })).toMatchObject({ ok: true, data: [] });
    expect(token).toHaveBeenLastCalledWith({ force: true });
    expect(fetchMock.mock.calls[1][1].headers.Authorization).toBe("Bearer new");
  });

  it("asks for a reconnect after a second 401", async () => {
    fetchMock.mockResolvedValue(ok("", 401));
    expect(await get("/v1/lots", {}, { deadline: far() })).toEqual({ ok: false, error: "reconnect", status: 401, retryable: false });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("asks for a reconnect when the login itself is refused after a 401", async () => {
    token.mockResolvedValueOnce("old").mockRejectedValueOnce(new Error("PropertyMe login failed, not retrying"));
    fetchMock.mockResolvedValue(ok("", 401));
    expect(await get("/v1/lots", {}, { deadline: far() })).toEqual({ ok: false, error: "reconnect", status: 401, retryable: false });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("retries a 429 after Retry-After, at most twice", async () => {
    vi.useFakeTimers();
    fetchMock.mockResolvedValue(ok("", 429, { "retry-after": "3" }));
    const p = get("/v1/tasks", {}, { deadline: Date.now() + 60_000 });
    await vi.advanceTimersByTimeAsync(3_000);
    await vi.advanceTimersByTimeAsync(8_000);
    expect(await p).toMatchObject({ ok: false, status: 429, retryable: true });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("does not wait past the deadline", async () => {
    fetchMock.mockResolvedValue(ok("", 503));
    const r = await get("/v1/tasks", {}, { deadline: Date.now() + 1_000 });
    expect(r).toMatchObject({ ok: false, status: 503, error: expect.stringContaining("no time left") });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("does not retry a 404", async () => {
    fetchMock.mockResolvedValue(ok("", 404));
    expect(await get("/v1/nothing", {}, { deadline: far() })).toMatchObject({ ok: false, status: 404, retryable: false });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
