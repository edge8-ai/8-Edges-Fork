import { beforeEach, describe, expect, it, vi } from "vitest";

// A social post with text always ends up with an image: its own set, or the
// campaign's blog hero when the set cannot be made.
type Post = Record<string, unknown>;
const db = vi.hoisted(() => ({ posts: [] as Post[], blogs: [] as Post[] }));
vi.mock("@/kernel/data/supabase", () => {
  const query = (rows: () => Post[]) => {
    const q: Record<string, unknown> = { then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: rows(), error: null }).then(ok) };
    for (const m of ["in", "is", "not", "neq", "order", "eq", "range"]) q[m] = () => q;
    return q;
  };
  return { companyOs: { from: () => ({ select: (cols: string) => query(() => (cols.startsWith("campaign_id") ? db.blogs : db.posts)) }) } };
});
const engine = vi.hoisted(() => ({ fail: new Set<string>(), order: [] as string[] }));
vi.mock("./campaign-image-set", () => ({
  generateImageSet: async (id: string) => {
    engine.order.push(id);
    return engine.fail.has(id) ? { ok: false, error: "The words broke the rules." } : { ok: true, card: { slides: [{ url: `${id}.png` }] } };
  },
}));
vi.mock("@/kernel/config/dates", async (original) => ({ ...(await original<typeof import("@/kernel/config/dates")>()), saigonToday: () => "2026-12-07" }));
vi.mock("./campaign-hero", () => ({ generateHero: vi.fn(), redrawHero: vi.fn() }));
const recordAssetImage = vi.hoisted(() => vi.fn(async (_input: unknown): Promise<{ ok: boolean; error?: string }> => ({ ok: true })));
vi.mock("./marketing-images", () => ({ recordAssetImage }));

const { makeMissingImages } = await import("./missing-images");
const post = (id: string, campaign: Post | null = { status: "done", writer_step: "done", writer_error: null }, over: Post = {}) => ({
  id, title: id, channel: "linkedin", copy_md: "Text", publish_date: "2026-12-08", campaign_id: campaign ? "c1" : null, marketing_campaigns: campaign, ...over,
});

beforeEach(() => {
  db.posts = [];
  db.blogs = [{ campaign_id: "c1", image_url: "hero.png", publish_date: "2026-12-01" }];
  engine.fail.clear();
  engine.order.length = 0;
  recordAssetImage.mockClear();
  recordAssetImage.mockResolvedValue({ ok: true });
});

describe("makeMissingImages", () => {
  it("makes images once a run is parked, finished or stopped, and waits while it moves", async () => {
    db.posts = [
      post("done"),
      post("ready", { status: "active", writer_step: "ready", writer_error: null }),
      post("stopped", { status: "active", writer_step: "channels", writer_error: "Leaned on a style." }),
      post("by-hand", null),
      post("moving", { status: "active", writer_step: "seo", writer_error: null }),
      post("archived", { status: "archived", writer_step: "done", writer_error: null }),
      post("no-text", undefined, { copy_md: "  " }),
    ];
    const run = await makeMissingImages();
    expect(run).toMatchObject({ missing: 4, made: ["done", "ready", "stopped", "by-hand"], hero: [], stuck: [], deferred: 0 });
  });

  it("leaves past posts alone, unless their blog is still to come", async () => {
    db.posts = [post("today", undefined, { publish_date: "2026-12-07" }), post("past", undefined, { publish_date: "2026-12-06" }), post("undated", undefined, { publish_date: null })];
    expect((await makeMissingImages()).made).toEqual(["today"]);
    db.blogs = [{ campaign_id: "c1", image_url: "hero.png", publish_date: "2026-12-21" }];
    expect((await makeMissingImages()).made).toEqual(["today", "past", "undated"]);
  });

  it("gives a post the blog hero when its own images cannot be made", async () => {
    db.posts = [post("a"), post("b")];
    engine.fail.add("a");
    const run = await makeMissingImages();
    expect(run.hero).toEqual([{ id: "a", title: "a", reason: "The words broke the rules." }]);
    expect(run.made).toEqual(["b"]);
    expect(recordAssetImage).toHaveBeenCalledWith(expect.objectContaining({ entryId: "a", url: "hero.png" }));
  });

  it("names a post that ends with no image, whether the hero is missing or could not be saved", async () => {
    db.posts = [post("no-hero", null), post("unsaved")];
    engine.fail.add("no-hero").add("unsaved");
    recordAssetImage.mockResolvedValue({ ok: false, error: "timeout" });
    const run = await makeMissingImages();
    expect(run.stuck.map((p) => p.id).sort()).toEqual(["no-hero", "unsaved"]);
  });

  it("starts with the posts that cannot fail, and leaves the rest for the next run when time is short", async () => {
    db.posts = [post("no-hero", null), post("a"), post("b")];
    let t = 0;
    const run = await makeMissingImages(() => (t += 90_000));
    expect(engine.order).toEqual(["a", "b"]);
    expect(run.deferred).toBe(1);
  });
});
