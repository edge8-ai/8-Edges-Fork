// Publishing to a Facebook Page against a stand-in Graph API: one final call
// makes the post public, nothing retries, and a live post is never reported as
// not posted.
import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ getEntry: vi.fn(), listAssetImages: vi.fn(), recordAudit: vi.fn(), log: vi.fn(), write: vi.fn() }));
vi.mock("./marketing-calendar", () => ({ getEntry: m.getEntry, listBrands: async () => [{ id: "brand-aio", slug: "ai-officer", name: "AI Officer" }] }));
vi.mock("./marketing-images", () => ({ listAssetImages: m.listAssetImages }));
vi.mock("@/kernel/audit/audit", () => ({ recordAudit: m.recordAudit }));
vi.mock("@/kernel/config/log", () => ({ log: m.log }));
vi.mock("@/kernel/data/supabase", () => {
  const chain = (kind: string, values: unknown) => {
    const q = { eq: () => q, select: async () => m.write(kind, values) };
    return q;
  };
  return { companyOs: { from: () => ({ update: (v: unknown) => chain("update", v), insert: (v: unknown) => chain("insert", v) }) } };
});

const { facebookEntryImages, facebookEntryProblem, publishFacebookPost } = await import("./facebook-post");

const PAGE = { pageId: "100", brandSlug: "ai-officer", token: "system-token" };
const entry = { id: "e1", channel: "facebook", brandId: "brand-aio", status: "drafted", postedUrl: null } as const;
const post = { message: "Hello", link: null, imageUrls: [] as string[], contentId: null as string | null };
const answer = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const fetchMock = vi.fn();
const calls = () => fetchMock.mock.calls.map(([url, init]) => ({ url: String(url), auth: init.headers.Authorization, body: init.body ? JSON.parse(init.body) : null }));

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal("fetch", fetchMock);
  m.getEntry.mockResolvedValue(entry);
  m.write.mockResolvedValue({ data: [{ id: "e1" }], error: null });
});

describe("publishing", () => {
  it("uploads images unpublished, posts once with the Page token, and marks the entry published", async () => {
    fetchMock
      .mockResolvedValueOnce(answer({ access_token: "page-token", id: "100" }))
      .mockResolvedValueOnce(answer({ id: "ph1" }))
      .mockResolvedValueOnce(answer({ id: "ph2" }))
      .mockResolvedValueOnce(answer({ id: "100_200" }));
    expect(await publishFacebookPost(PAGE, { ...post, imageUrls: ["https://i.test/1.png", "https://i.test/2.png"], contentId: "e1" }, "poster@example.test")).toEqual({ ok: true });
    const sent = calls();
    expect(sent.map((c) => c.auth)).toEqual(["Bearer system-token", "Bearer page-token", "Bearer page-token", "Bearer page-token"]);
    expect(sent.some((c) => c.url.includes("token="))).toBe(false);
    expect(sent[1].body).toEqual({ url: "https://i.test/1.png", published: false });
    expect(sent[3]).toMatchObject({ url: expect.stringMatching(/\/100\/feed$/), body: { message: "Hello", attached_media: [{ media_fbid: "ph1" }, { media_fbid: "ph2" }] } });
    expect(m.write).toHaveBeenCalledWith("update", { status: "published", posted_url: "https://www.facebook.com/100/posts/200", copy_md: "Hello" });
    expect(m.recordAudit).toHaveBeenCalledWith(expect.objectContaining({ recordId: "e1", actor: "poster@example.test" }));
  });

  it("adds a calendar entry for a post that had none", async () => {
    fetchMock.mockResolvedValueOnce(answer({ access_token: "page-token" })).mockResolvedValueOnce(answer({ id: "100_200" }));
    await publishFacebookPost(PAGE, { ...post, link: "https://example.test" }, "poster@example.test");
    expect(calls()[1].body).toEqual({ message: "Hello", link: "https://example.test" });
    expect(m.write).toHaveBeenCalledWith("insert", expect.objectContaining({ status: "published", channel: "facebook", brand_id: "brand-aio", created_by: "poster@example.test" }));
  });

  it("posts nothing when the entry was published during the hold", async () => {
    m.getEntry.mockResolvedValue({ ...entry, postedUrl: "https://www.facebook.com/x" });
    expect(await publishFacebookPost(PAGE, { ...post, contentId: "e1" }, "p")).toMatchObject({ ok: false });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("stops before the post when an image is refused", async () => {
    fetchMock.mockResolvedValueOnce(answer({ access_token: "page-token" })).mockResolvedValueOnce(answer({ error: { message: "Bad image" } }, 400));
    expect(await publishFacebookPost(PAGE, { ...post, imageUrls: ["https://i.test/1.png"] }, "p")).toEqual({ ok: false, error: "Nothing was posted. Bad image" });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("tells a refusal from a lost answer, and retries neither", async () => {
    fetchMock.mockResolvedValueOnce(answer({ access_token: "t" })).mockResolvedValueOnce(answer({ error: { message: "No permission" } }, 403));
    expect(await publishFacebookPost(PAGE, post, "p")).toMatchObject({ ok: false, error: expect.stringContaining("Nothing was posted") });
    for (const lost of [() => Promise.reject(new Error("timeout")), () => Promise.resolve(answer({}, 500))]) {
      fetchMock.mockReset();
      fetchMock.mockResolvedValueOnce(answer({ access_token: "t" })).mockImplementationOnce(lost);
      expect(await publishFacebookPost(PAGE, post, "p")).toMatchObject({ ok: false, error: expect.stringContaining("may be live") });
      expect(fetchMock).toHaveBeenCalledTimes(2);
    }
    expect(m.write).not.toHaveBeenCalled();
  });

  it("still reports a live post as posted when the calendar cannot be updated", async () => {
    fetchMock.mockResolvedValueOnce(answer({ access_token: "t" })).mockResolvedValueOnce(answer({ id: "100_200" }));
    m.write.mockResolvedValue({ data: null, error: { message: "down" } });
    expect(await publishFacebookPost(PAGE, post, "p")).toEqual({ ok: true });
    expect(m.log).toHaveBeenCalledWith("error", "facebook-post-not-recorded", expect.objectContaining({ postedUrl: "https://www.facebook.com/100/posts/200" }));
  });
});

it("accepts only this brand's unpublished Facebook entries", () => {
  expect(facebookEntryProblem(entry, "brand-aio")).toBeNull();
  for (const e of [null, { ...entry, channel: "linkedin" as const }, { ...entry, brandId: "x" }, { ...entry, status: "published" as const }, { ...entry, status: "skipped" as const }]) expect(facebookEntryProblem(e, "brand-aio")).not.toBeNull();
});

it("posts the selected image, or the entry's own when none is selected", async () => {
  m.listAssetImages.mockResolvedValue([{ isSelected: false, url: "old" }, { isSelected: true, url: "chosen", card: null }]);
  expect(await facebookEntryImages({ id: "e1", imageUrl: "own" })).toEqual(["chosen"]);
  m.listAssetImages.mockResolvedValue([]);
  expect(await facebookEntryImages({ id: "e1", imageUrl: "own" })).toEqual(["own"]);
  expect(await facebookEntryImages({ id: "e1", imageUrl: null })).toEqual([]);
});
