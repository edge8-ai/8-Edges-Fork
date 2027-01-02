// The catalog over a table that several servers share (./rows.ts): the same
// saving, discarding and publishing as catalog.test.ts checks, and what happens
// when two people change one course at the same moment.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { kiteRepair } from "./__fixtures__/courses";
const kept = vi.hoisted(() => ({ store: null as unknown as ReturnType<typeof import("./rows-in-memory").memoryStore> }));
// The store is a database table and a bucket; these tests are about neither, so they keep both in memory.
vi.mock("../../content/courses", async () => {
  const { flyingAKite, kiteRepair } = await import("./__fixtures__/courses");
  return { COURSE_FILES: [flyingAKite, kiteRepair] };
});
vi.mock("../../data/course-store", async () => {
  kept.store = (await import("./rows-in-memory")).memoryStore();
  return kept.store.module;
});

import { changeDraft, discardDraft, getCourseRow, listCourseRows, publishDraft, saveDraft } from "./catalog";
import { findCourse, visibleCourses } from "./list";

const ANN = "00000000-0000-4000-8000-000000000001";
const BO = "00000000-0000-4000-8000-000000000002";
const at = (minute: number) => new Date(Date.UTC(2026, 2, 4, 2, minute));
const sample = (title = "Sample Course"): Record<string, unknown> => ({ ...structuredClone(kiteRepair), slug: "sample-course", title });

beforeEach(() => kept.store.reset());

describe("the catalog over a shared table", () => {
  it("saves, edits, publishes and discards", async () => {
    expect((await listCourseRows()).map((r) => r.slug)).toEqual(["flying-a-kite", "kite-repair"]);
    expect((await saveDraft(ANN, sample(), at(0))).ok).toBe(true);
    expect(await findCourse("sample-course", false)).toBeUndefined();

    const edited = await changeDraft(ANN, "sample-course", [{ part: "details", value: { title: "Sample Course, again" } }], at(1));
    expect(edited.ok).toBe(true);

    const published = await publishDraft(ANN, "sample-course", false, at(2));
    expect(published).toMatchObject({ ok: true, row: { version: 1, draft: null, published_by: ANN } });
    expect((await findCourse("sample-course", false))?.title).toBe("Sample Course, again");
    expect((await visibleCourses(false)).map((c) => c.slug)).toContain("sample-course");

    await saveDraft(BO, sample("Sample Course, third"), at(3));
    expect(await discardDraft("sample-course")).toEqual({ ok: true });
    expect(await getCourseRow("sample-course")).toMatchObject({ version: 1, draft: null });
    expect((await findCourse("sample-course", false))?.title).toBe("Sample Course, again");
  });

  it("removes a course that was only ever a draft when its draft is discarded", async () => {
    await saveDraft(ANN, sample(), at(0));
    expect(await discardDraft("sample-course")).toEqual({ ok: true });
    expect(await getCourseRow("sample-course")).toBeUndefined();
    expect(await kept.store.table().all()).toEqual([]);
  });

  it("keeps the other person's row when two save the same course at once", async () => {
    await saveDraft(ANN, sample(), at(0));
    // Bo's save lands between Ann's read and Ann's write.
    kept.store.table().beforeNextWrite(async () => {
      const stored = (await kept.store.table().one("sample-course"))!;
      await kept.store.table().put({ ...stored, draft: { ...stored.draft!, title: "Bo's title" }, draft_at: at(1).toISOString(), draft_by: BO }, { version: stored.version, draft_at: stored.draft_at });
    });
    const result = await saveDraft(ANN, sample("Ann's title"), at(2));
    // Ann's save is a whole course, so hers is the draft kept; it was written over Bo's row, not over the one she first read.
    expect(result).toMatchObject({ ok: true, row: { draft_by: ANN, draft_at: at(2).toISOString() } });
    expect((await getCourseRow("sample-course"))?.draft?.title).toBe("Ann's title");
    // Four writes were asked for: the first save, Ann's refused one, Bo's, and Ann's again.
    expect(kept.store.table().writes()).toBe(4);
  });

  it("publishes nothing when the draft was changed while it was being published", async () => {
    await saveDraft(ANN, sample(), at(0));
    kept.store.table().beforeNextWrite(async () => {
      const stored = (await kept.store.table().one("sample-course"))!;
      await kept.store.table().put({ ...stored, draft: { ...stored.draft!, title: "Changed under Ann" }, draft_at: at(1).toISOString(), draft_by: BO }, { version: stored.version, draft_at: stored.draft_at });
    });
    const result = await publishDraft(ANN, "sample-course", false, at(2));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("changed by someone else");
    const row = await getCourseRow("sample-course");
    expect(row).toMatchObject({ version: 0, published: null, draft_by: BO });
    expect(row?.draft?.title).toBe("Changed under Ann");
    expect(await findCourse("sample-course", false)).toBeUndefined();
  });

  it("publishes a course once when two people publish it at once", async () => {
    await saveDraft(ANN, sample(), at(0));
    const both = await Promise.all([publishDraft(ANN, "sample-course", false, at(1)), publishDraft(BO, "sample-course", false, at(1))]);
    expect(both.filter((r) => r.ok)).toHaveLength(1);
    expect(await getCourseRow("sample-course")).toMatchObject({ version: 1, draft: null });
  });

  it("publishes a draft written in the app's code, which has no row yet", async () => {
    const result = await publishDraft(ANN, "kite-repair", true, at(0));
    expect(result).toMatchObject({ ok: true, row: { version: 1 } });
    expect((await kept.store.table().all()).map((r) => r.slug)).toEqual(["kite-repair"]);
  });
});
